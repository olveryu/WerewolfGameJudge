/** Private service: the router cannot submit SQL or read game data. */
export default {
  async fetch(request, env) {
    if (request.method !== 'GET' || new URL(request.url).pathname !== '/pending')
      return new Response(null, { status: 404 });
    const { results } = await env.REGISTRY.prepare(
      "SELECT pr, MAX(state <> 'live') AS pending, MAX(CASE WHEN state='live' THEN name END) AS live FROM previews GROUP BY pr",
    ).all();
    return Response.json(results);
  },
};
