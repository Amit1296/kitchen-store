// City guide content. Each city lives in its own file so the text stays
// genuinely local and easy to review; this module only assembles them.

const REGIONS = [
  { id: "north", name: "North India", blurb: "Delhi NCR, Rajasthan and the Gangetic plain." },
  { id: "west", name: "West India", blurb: "Maharashtra and Gujarat, from the coast to Kathiawar." },
  { id: "central", name: "Central India", blurb: "Malwa and the lakeside capital of Madhya Pradesh." },
  { id: "south", name: "South India", blurb: "The Deccan, Karnataka, Tamil Nadu, Kerala and coastal Andhra." },
  { id: "east", name: "East and Northeast India", blurb: "Bengal, Bihar, Odisha and the Brahmaputra valley." },
];

const FILES = {
  north: ["delhi", "gurugram", "noida", "jaipur", "lucknow", "chandigarh", "agra", "varanasi"],
  west: ["mumbai", "pune", "ahmedabad", "surat", "vadodara", "rajkot", "nagpur", "nashik"],
  central: ["indore", "bhopal"],
  south: ["bengaluru", "hyderabad", "chennai", "kochi", "coimbatore", "visakhapatnam", "mysuru", "madurai"],
  east: ["kolkata", "patna", "bhubaneswar", "guwahati"],
};

const cities = [];
for (const region of REGIONS) {
  for (const slug of FILES[region.id]) {
    const city = require(`./${region.id}/${slug}`);
    if (city.slug !== slug) throw new Error(`City slug mismatch: expected ${slug}, got ${city.slug}`);
    if (city.region !== region.id) throw new Error(`City region mismatch for ${slug}`);
    cities.push(city);
  }
}

const bySlug = new Map();
for (const city of cities) {
  if (bySlug.has(city.slug)) throw new Error(`Duplicate city slug: ${city.slug}`);
  bySlug.set(city.slug, city);
}

for (const city of cities) {
  for (const nearbySlug of city.nearby || []) {
    if (!bySlug.has(nearbySlug)) throw new Error(`City ${city.slug} lists unknown nearby city ${nearbySlug}`);
  }
}

module.exports = { regions: REGIONS, cities, bySlug };
