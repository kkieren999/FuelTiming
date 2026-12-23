import type { Station } from "./types";

type Searchable = Pick<Station, "name" | "brand" | "address" | "suburb" | "postcode">;

// Apply the same spelling rules to both the catalogue and the query.
function normalise(text: string) {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}|['’]/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\b(?:7|seven) ?(?:eleven|11)\b/g, "7eleven")
    .replace(/\b(?:b p|british petroleum)\b/g, "bp")
    .replace(/\be g\b/g, "eg")
    .replace(/\bu go\b/g, "ugo")
    .replace(/\bmt\b/g, "mount")
    .replace(/\brd\b/g, "road")
    .replace(/\bst\b/g, "street")
    .replace(/\bave\b/g, "avenue")
    .replace(/\bhwy\b/g, "highway");
}

// Keep extra terms scoped to the retailer. Ignoring "oil" or "petroleum"
// in every query would also match unrelated stations in the same suburb.
const aliases = new Map([
  ["liberty", "liberty oil"],
  ["united", "united petroleum"],
  ["metro", "metro fuels metro petroleum"],
  ["freedom", "freedom fuels"],
]);

// Search shortcuts for groups of suburbs in the QLD catalogue, not council
// boundaries. A city-only query must not bring in distant roads named after it.
const cityPostcodes = new Map([
  ["brisbane", /^4(?:0\d\d|1[0-7]\d)$/],
  ["gold coast", /^42(?:0[89]|1\d|2[0-8])$/],
  ["sunshine coast", /^45(?:5\d|6[0-8]|7[2-5])$/],
  ["toowoomba", /^4350$/],
  ["ipswich", /^430[0-5]$/],
  ["hervey bay", /^4655$/],
  ["bundaberg", /^4670$/],
  ["gladstone", /^4680$/],
  ["rockhampton", /^470[01]$/],
  ["mackay", /^47(?:40|50|51)$/],
  ["townsville", /^481[0124578]$/],
  ["mount isa", /^4825$/],
  ["cairns", /^(?:486[589]|487[089])$/],
]);

/** Compile once per search. Keep partial words and allow any word order. */
export function stationSearch(query: string): (station: Searchable) => boolean {
  if (!query.trim()) return () => true;
  const text = normalise(query);
  if (/^4\d{3}$/.test(text)) return (site) => site.postcode === text;
  const city = /\b(street|road|avenue|highway|drive|lane|terrace|way)\b/.test(text)
    ? undefined
    : Array.from(cityPostcodes).find(([name]) => (" " + text + " ").includes(" " + name + " "));
  if (!text) return () => false;
  const terms = (city ? text.replace(city[0], "") : text).split(" ").filter(Boolean);
  return (site) => {
    if (city) {
      // A remote Lakeland station also has postcode 4870 in the source.
      const inArea =
        city[1].test(site.postcode) && !(city[0] === "cairns" && site.suburb === "Lakeland");
      if (!inArea && normalise(site.suburb) !== city[0])
        return normalise(site.name) === text || normalise(site.address) === text;
      if (!terms.length) return true;
    }
    const brand = normalise(site.brand);
    const name = normalise(site.name);
    const extra = aliases.get(brand.split(" ")[0]) ?? aliases.get(name.split(" ")[0]);
    const address = normalise([site.address, site.suburb, site.postcode].join(" "));
    // Preserve joined spellings such as LibertyOil and MtGravatt without
    // creating accidental words between the name, brand and address.
    const fields = [name, brand, extra ?? "", address];
    const joined = fields.map((value) => value.replaceAll(" ", "")).join(" ");
    const original = [site.name, site.brand, site.address, site.suburb]
      .map((value) => value.toLowerCase().replace(/[^a-z0-9]/g, ""))
      .join(" ");
    return terms.every((word) => joined.includes(word) || original.includes(word));
  };
}
