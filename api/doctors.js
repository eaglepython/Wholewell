// Find licensed clinicians in the US from the public NPPES NPI Registry (CMS). Free, no key.
// The registry has no CORS, so the page calls it through this function.
const NPI = "https://npiregistry.cms.hhs.gov/api/";

// Plain-language choices mapped to NPI taxonomy descriptions (partial match in the registry).
export const SPECIALTIES = {
  integrative: "Integrative Medicine",
  family: "Family Medicine",
  internal: "Internal Medicine",
  naturopath: "Naturopath",
  acupuncture: "Acupuncturist",
  chiropractic: "Chiropractor",
  nutrition: "Dietitian, Registered",
  mental: "Psychiatry",
  psychology: "Psychologist",
  women: "Obstetrics & Gynecology",
  children: "Pediatrics",
  heart: "Cardiovascular Disease",
  diabetes: "Endocrinology",
  digestion: "Gastroenterology",
  pain: "Pain Medicine",
  np: "Nurse Practitioner",
  massage: "Massage Therapist",
};

const clean = (v, max = 40) => String(v || "").replace(/[^\p{L}\p{N} .'\-]/gu, "").trim().slice(0, max);
const title = (s) => String(s || "").toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
const phone = (p) => { const d = String(p || "").replace(/\D/g, ""); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p || ""; };

export default async function handler(req, res) {
  const q = req.query || {};
  const specialty = SPECIALTIES[String(q.specialty || "")] ? String(q.specialty) : "integrative";
  const zip = String(q.zip || "").replace(/\D/g, "").slice(0, 5);
  const city = clean(q.city);
  const state = String(q.state || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
  const name = clean(q.name, 30);
  const skip = Math.max(0, Math.min(1000, parseInt(q.skip, 10) || 0));
  if (zip.length < 3 && !(city && state) && !state) return res.status(400).json({ error: "need_location" });

  const params = new URLSearchParams({ version: "2.1", enumeration_type: "NPI-1", taxonomy_description: SPECIALTIES[specialty], limit: "20", skip: String(skip) });
  if (zip.length === 5) params.set("postal_code", zip);
  else if (zip.length >= 3) params.set("postal_code", zip + "*");
  if (city) params.set("city", city);
  if (state) params.set("state", state);
  if (name) params.set("last_name", name.length >= 2 ? name + "*" : name);

  try {
    const r = await fetch(`${NPI}?${params}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    const j = await r.json();
    if (j?.Errors?.length) return res.status(400).json({ error: "bad_search", detail: String(j.Errors[0]?.description || "").slice(0, 160) });
    const doctors = (j?.results || []).map((d) => {
      const b = d.basic || {};
      const loc = (d.addresses || []).find((a) => a.address_purpose === "LOCATION") || (d.addresses || [])[0] || {};
      const txs = d.taxonomies || [], want = SPECIALTIES[specialty].toLowerCase();
      const hit = txs.find((t) => String(t.desc || "").toLowerCase().includes(want)), prim = txs.find((t) => t.primary) || txs[0] || {};
      const tx = { desc: [hit?.desc, prim.desc].filter((x, i, a) => x && a.indexOf(x) === i).join(" \u00b7 ") };
      return {
        npi: String(d.number || ""),
        name: [b.name_prefix && b.name_prefix !== "--" ? title(b.name_prefix) : "", title(b.first_name), title(b.last_name)].filter(Boolean).join(" "),
        credential: String(b.credential || "").replace(/\./g, "").slice(0, 20),
        specialty: tx.desc || "",
        address: [title(loc.address_1), title(loc.address_2)].filter(Boolean).join(", "),
        city: title(loc.city), state: loc.state || "", zip: String(loc.postal_code || "").slice(0, 5),
        phone: phone(loc.telephone_number),
      };
    }).filter((d) => d.npi && d.name)
      // The registry also matches mailing addresses: keep only clinicians who practice in the place searched.
      .filter((d) => (!zip || d.zip.startsWith(zip)) && (!state || d.state === state) && (!city || d.city.toLowerCase() === city.toLowerCase()));
    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    return res.status(200).json({ ok: true, specialty: SPECIALTIES[specialty], count: doctors.length, more: (j?.results || []).length === 20, doctors });
  } catch (e) {
    return res.status(502).json({ error: "upstream" });
  }
}
