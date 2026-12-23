-- hfood 첫 화면이 읽을 자료를 미리 만들어 둔다 (2026-12-23 실서버 적용 완료, 기록용)
create table if not exists public.home_snapshots (
  key text primary key, version jsonb not null, payload jsonb not null,
  source_sig text not null, updated_at timestamptz not null default now()
);
create table if not exists public.ingredient_products (
  keyword text not null, id bigint not null, product_name text, manufacturer text, registered_at date,
  functional_ingredients text[], functionality text, product_shape text, api_listed boolean, recognition_nos text[],
  primary key (keyword, id)
);
create index if not exists ingredient_products_kw_date on public.ingredient_products (keyword, registered_at desc);
alter table public.home_snapshots enable row level security;
alter table public.ingredient_products enable row level security;
create policy "public read" on public.home_snapshots for select using (true);
create policy "public read" on public.ingredient_products for select using (true);
revoke insert, update, delete, truncate on public.home_snapshots, public.ingredient_products from anon, authenticated;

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
revoke all on function public.refresh_home_if_stale(boolean) from public, anon, authenticated;

create or replace function public.products_with_keywords(p_keywords text[], p_from date)
returns jsonb language sql stable set search_path to 'public'
as $function$
  select coalesce(jsonb_object_agg(k.keyword, coalesce(r.rows, '[]'::jsonb)), '{}'::jsonb)
  from (select distinct unnest(p_keywords[1:60]) as keyword) k
  left join lateral (
    select jsonb_agg(to_jsonb(x) - 'keyword' order by x.registered_at desc) as rows
    from (select * from public.ingredient_products ip
          where ip.keyword = k.keyword and ip.registered_at >= p_from
          order by ip.registered_at desc limit 10000) x
  ) r on true;
$function$;
grant execute on function public.products_with_keywords(text[], date) to anon, authenticated, service_role;

select cron.schedule('home-precompute', '3-59/10 * * * *', 'select public.refresh_home_if_stale()');
