// 사용 종료된 점검용 함수. 실제 수집은 mfds-collector(크롤링)와 mfds-api-sync(오픈API)가 맡는다.
Deno.serve(() => new Response(JSON.stringify({ gone: true }), { status: 410, headers: { "Content-Type": "application/json" } }));
