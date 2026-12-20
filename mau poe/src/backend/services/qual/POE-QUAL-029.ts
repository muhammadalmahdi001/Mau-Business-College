import { defineService, ensure } from "../../core/service";
import { hmacHex, safeEqualHex } from "../../core/hash";

export interface SignedSource {
  sourceId: string;
  payload: string;
  issuedAt: string;
  nonce: string;
  signature: string;
}
export interface SourceVerifyInput {
  signed: SignedSource;
  keys: Record<string, string>;
  seenNonces: string[];
  maxSkewMin?: number;
}
export interface SourceVerifyOutput {
  status: "verified" | "failed" | "unverifiable";
  reasons: string[];
  nonceToRecord: string | null;
}

/** Verifies an HMAC-signed evidence payload from an external source; when no key exists the result is 'unverifiable', never 'verified'. */
export default defineService<SourceVerifyInput, SourceVerifyOutput>(
  {
    code: "POE-QUAL-029",
    name: "Support evidence source verification where technically available",
    roles: ["internal_verifier", "qa_officer", "internal_assessor", "system_admin"],
  },
  ({ signed, keys, seenNonces, maxSkewMin = 10 }, ctx) => {
    const key = keys[signed.sourceId];
    if (!key)
      return {
        status: "unverifiable",
        reasons: [`no verification key is configured for source '${signed.sourceId}'`],
        nonceToRecord: null,
      };
    ensure(key.length >= 16, "configured key is too short to be trusted");
    const reasons: string[] = [];
    const expected = hmacHex(
      key,
      `${signed.sourceId}|${signed.issuedAt}|${signed.nonce}|${signed.payload}`,
    );
    if (!/^[a-f0-9]{64}$/.test(signed.signature) || !safeEqualHex(expected, signed.signature))
      reasons.push("signature does not match the payload");
    if (seenNonces.includes(signed.nonce)) reasons.push("nonce was already used; possible replay");
    const skew = Math.abs(ctx.now().getTime() - Date.parse(signed.issuedAt)) / 60000;
    if (isNaN(skew) || skew > maxSkewMin)
      reasons.push(
        `issue time is ${isNaN(skew) ? "invalid" : Math.round(skew) + " minutes"} from now; limit is ${maxSkewMin}`,
      );
    return reasons.length
      ? { status: "failed", reasons, nonceToRecord: null }
      : { status: "verified", reasons: [], nonceToRecord: signed.nonce };
  },
);
