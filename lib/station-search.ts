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

/** Compile once per search. Keep partial words and allow any word order. */
export function stationSearch(query: string): (station: Searchable) => boolean {
  if (!query.trim()) return () => true;
  const terms = normalise(query).split(" ").filter(Boolean);
  if (!terms.length) return () => false;
  return (site) => {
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
