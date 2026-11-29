// Daily research digest: recent randomized trials and systematic reviews on integrative approaches, from PubMed (free, no key).
// Cached at the edge for a day; a Vercel cron calls it each morning so the list stays fresh.
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const TOPICS = {
  all: '("complementary therapies"[MeSH] OR "dietary supplements"[MeSH] OR "plant preparations"[MeSH] OR "herb-drug interactions"[MeSH] OR acupuncture[tiab] OR yoga[tiab] OR "tai chi"[tiab] OR mindfulness[tiab])',
  sleep: '(insomnia[tiab] AND (CBT-I[tiab] OR melatonin[tiab] OR mindfulness[tiab] OR acupuncture[tiab]))',
  heart: '((hypertension[tiab] OR "blood pressure"[tiab]) AND ("complementary therapies"[MeSH] OR yoga[tiab] OR "tai chi"[tiab] OR "dietary supplements"[MeSH]))',
  pain: '(("low back pain"[tiab] OR osteoarthritis[tiab] OR migraine[tiab]) AND ("complementary therapies"[MeSH] OR acupuncture[tiab] OR yoga[tiab] OR massage[tiab]))',
  mood: '((depression[tiab] OR anxiety[tiab]) AND ("complementary therapies"[MeSH] OR mindfulness[tiab] OR exercise[tiab] OR "dietary supplements"[MeSH]))',
};
const DESIGN = ' AND (randomized controlled trial[pt] OR systematic review[pt] OR meta-analysis[pt]) AND english[la]';

export default async function handler(req, res) {
  const topic = TOPICS[String(req.query?.topic || "all")] ? String(req.query?.topic || "all") : "all";
  try {
    const q = new URLSearchParams({ db: "pubmed", term: TOPICS[topic] + DESIGN, retmode: "json", retmax: "8", sort: "pub_date", datetype: "pdat", reldate: "45", tool: "wholewell" });
    const s = await (await fetch(`${EUTILS}/esearch.fcgi?${q}`, { signal: AbortSignal.timeout(10000) })).json();
    const ids = s?.esearchresult?.idlist || [];
    let items = [];
    if (ids.length) {
      const sum = await (await fetch(`${EUTILS}/esummary.fcgi?db=pubmed&retmode=json&tool=wholewell&id=${ids.join(",")}`, { signal: AbortSignal.timeout(10000) })).json();
      items = ids.map((id) => sum?.result?.[id]).filter(Boolean).map((r) => ({
        id: r.uid, title: String(r.title || "").replace(/<[^>]+>/g, "").trim(), journal: r.source || "", date: r.pubdate || "",
        design: (r.pubtype || []).find((t) => /Meta-Analysis|Systematic Review|Randomized Controlled Trial/.test(t)) || "Study",
        url: `https://pubmed.ncbi.nlm.nih.gov/${r.uid}/`,
      }));
    }
    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=86400");
    return res.status(200).json({ ok: true, topic, updated: new Date().toISOString(), items });
  } catch (e) {
    console.error("digest", String(e?.message || e));
    res.setHeader("Cache-Control", "public, s-maxage=600");
    return res.status(502).json({ ok: false, items: [] });
  }
}
