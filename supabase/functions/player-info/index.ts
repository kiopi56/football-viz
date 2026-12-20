/**
 * supabase/functions/player-info/index.ts
 *
 * Supabase Edge Function — api-sports.io 選手情報プロキシ
 *
 * フロントエンドから { playerId } を受け取り、api-sports.io の /players を
 * season=2025 → 2024 の順で検索して { player } を返す（見つからなければ null）。
 * APISPORTS_KEY は Supabase Secrets で管理し、ブラウザには渡さない。
 *
 * Secrets 設定:
 *   supabase secrets set APISPORTS_KEY=<your-key>
 *
 * デプロイ:
 *   supabase functions deploy player-info --no-verify-jwt
 */

const APISPORTS_URL = "https://v3.football.api-sports.io";
const SEASONS       = [2025, 2024];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function mapApiPosition(apiPos: string | undefined) {
  if (!apiPos) return null;
  const p = apiPos.toLowerCase();
  if (p.includes("goalkeeper")) return "G";
  if (p.includes("defender"))   return "D";
  if (p.includes("midfielder")) return "M";
  if (p.includes("attacker") || p.includes("forward")) return "F";
  return null;
}

// deno-lint-ignore no-explicit-any
async function fetchPlayer(playerId: number, season: number, apiKey: string): Promise<any> {
  const r = await fetch(`${APISPORTS_URL}/players?id=${playerId}&season=${season}`, {
    headers: { "x-apisports-key": apiKey },
  });
  if (!r.ok) return null;
  const body  = await r.json();
  const entry = body?.response?.[0];
  if (!entry) return null;
  const player = entry.player;
  const stats  = entry.statistics?.[0];
  return {
    id:          player.id,
    name:        player.name,
    number:      stats?.games?.number ?? null,
    pos:         mapApiPosition(stats?.games?.position),
    teamId:      stats?.team?.id   ?? null,
    teamName:    stats?.team?.name ?? null,
    appearances: stats?.games?.appearances ?? null,
    photo:       player.photo ?? null,
    fromApi:     true,
  };
}

Deno.serve(async (req: Request) => {
  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const { playerId } = await req.json();

    // 任意の文字列を api-sports に渡さないよう正の整数だけ受け付ける
    if (!Number.isInteger(playerId) || playerId <= 0) {
      return json({ error: "playerId (positive integer) is required" }, 400);
    }

    const apiKey = Deno.env.get("APISPORTS_KEY");
    if (!apiKey) {
      return json({ error: "APISPORTS_KEY is not configured" }, 500);
    }

    for (const season of SEASONS) {
      const player = await fetchPlayer(playerId, season, apiKey);
      if (player) return json({ player });
    }
    return json({ player: null });

  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Internal server error";
    return json({ error: msg }, 500);
  }
});
