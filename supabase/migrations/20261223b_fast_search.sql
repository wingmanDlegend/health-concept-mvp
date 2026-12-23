-- 분석 화면 제품 검색 전용 표와 함수 (2026-12-23 실서버 적용 완료, 기록용)
create table if not exists public.health_food_search (
  id bigint primary key,
  registered_at date,
  functionality text not null,
  txt text not null
);
alter table public.health_food_search alter column txt set storage main;
alter table public.health_food_search alter column functionality set storage main;
alter table public.health_food_search enable row level security;
create policy "public read" on public.health_food_search for select using (true);
revoke insert, update, delete, truncate on public.health_food_search from anon, authenticated;

create or replace function public.refresh_home_if_stale(p_force boolean default false)
returns text language plpgsql security definer
set search_path to 'public' set statement_timeout to '120s'
as $function$
declare
  sig text; old_sig text; old_at timestamptz; through date; v_from date; n int;
begin
  if not pg_try_advisory_xact_lock(hashtext('refresh_home_if_stale')) then return 'busy'; end if;
  select coalesce((select max(collected_at)::text from public.health_foods), '-') || ':' ||
         coalesce((select md5(string_agg(w::text, '|' order by w.keyword)) from public.ingredient_watchlist w), '-')
    into sig;
  select source_sig, updated_at into old_sig, old_at from public.home_snapshots where key = 'trends';
  if not p_force and old_sig = sig and old_at > now() - interval '24 hours' then return 'fresh'; end if;

  select max(registered_at) into through from public.health_foods;
  if through is null then return 'no data'; end if;
  v_from := (date_trunc('month', through) - interval '20 months')::date;

  -- 분석 화면 검색용 작은 표: 바뀐 행만 고친다
  insert into public.health_food_search as s (id, registered_at, functionality, txt)
  select id, registered_at, lower(coalesce(functionality, '')), lower(coalesce(search_text, '')) from public.health_foods
  on conflict (id) do update set registered_at = excluded.registered_at, functionality = excluded.functionality, txt = excluded.txt
    where (s.registered_at, s.functionality, s.txt) is distinct from (excluded.registered_at, excluded.functionality, excluded.txt);
  delete from public.health_food_search s where not exists (select 1 from public.health_foods h where h.id = s.id);

  delete from public.ingredient_products;
  insert into public.ingredient_products
  select w.keyword, h.id, h.product_name, h.manufacturer, h.registered_at, h.functional_ingredients,
         h.functionality, h.product_shape, h.api_listed, h.recognition_nos
  from (select h0.*, coalesce(array_to_string(h0.functional_ingredients, ','), '') || ',' || coalesce(h0.indicator_ingredients, '') as mats
        from public.health_foods h0
        where h0.registered_at is not null and coalesce(h0.product_name, '') not like '%수출%') h
  join public.ingredient_watchlist w
    on h.mats like any (w.material_patterns) and not (h.mats like any (w.exclude_patterns));
  get diagnostics n = row_count;

  insert into public.home_snapshots (key, version, payload, source_sig, updated_at)
  select 'trends',
         json_build_object('total', (select count(*) from public.health_foods),
                           'collectedAt', (select max(collected_at) from public.health_foods),
                           'dataThrough', through)::jsonb,
         (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb)
          from (select id, product_name, manufacturer, registered_at, functionality, functional_ingredients, quality_standards
                from public.health_foods where registered_at >= v_from) t),
         sig, now()
  on conflict (key) do update set version = excluded.version, payload = excluded.payload,
    source_sig = excluded.source_sig, updated_at = excluded.updated_at;
  return 'refreshed ' || n;
end $function$;

-- 검색 글(p_text) 또는 기능성 분류(p_func)에 낱말이 들어 있는 제품 id를 최근 신고 순으로
create or replace function public.search_product_ids(p_text text[], p_func text[], p_from date default null, p_limit int default 2500)
returns jsonb language sql stable set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(q.id order by q.registered_at desc nulls last, q.id desc), '[]'::jsonb)
  from (
    select s.id, s.registered_at from public.health_food_search s
    where (p_from is null or s.registered_at >= p_from)
      and (exists (select 1 from unnest(p_text[1:10]) k where k <> '' and strpos(s.txt, lower(k)) > 0)
        or exists (select 1 from unnest(p_func[1:10]) k where k <> '' and strpos(s.functionality, lower(k)) > 0))
    order by s.registered_at desc nulls last, s.id desc
    limit least(greatest(p_limit, 0), 5000)
  ) q;
$function$;

create or replace function public.count_products_matching(p_text text[])
returns integer language sql stable set search_path to 'public'
as $function$
  select count(*)::int from public.health_food_search s
  where exists (select 1 from unnest(p_text[1:10]) k where k <> '' and strpos(s.txt, lower(k)) > 0);
$function$;
grant execute on function public.search_product_ids(text[], text[], date, int), public.count_products_matching(text[]) to anon, authenticated, service_role;
