// Run on the PORTAL SERVER (Node 18+). Exchanges the portal's integration key for a live-class token for one signed-in portal user.
export interface EmbedToken {
  token: string;
  expiresInSec: number;
  user: { id: string; name: string; role: string };
}
export async function mintEmbedToken(
  baseUrl: string,
  integrationKey: string,
  externalId: string,
): Promise<EmbedToken> {
  const res = await fetch(new URL('/api/v1/b4/embed/token', baseUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-integration-key': integrationKey },
    body: JSON.stringify({ externalId }),
  });
  if (!res.ok)
    throw new Error(
      `live-class token request failed: ${res.status} ${(await res.json().catch(() => ({}))).error ?? ''}`,
    );
  return (await res.json()) as EmbedToken;
}
