// Server-side renderer for /cities and /cities/:slug.
// All text comes from lib/cities/*.js (trusted, hand-written local content).

const {
  escapeHtml,
  jsonForScript,
  renderHeader,
  renderCategoryNav,
  renderBreadcrumb,
  renderFooter,
} = require("./site-shell");

const CSS_VERSION = "5";

function formatINR(amount) {
  return "\u20B9" + Number(amount || 0).toLocaleString("en-IN");
}

function head({ title, description, canonical, jsonLd }) {
  const ldBlocks = jsonLd
    .map((obj) => `  <script type="application/ld+json">${jsonForScript(obj)}</script>`)
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en-IN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="KitchenPro">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <link rel="stylesheet" href="/css/style.css?v=${CSS_VERSION}">
${ldBlocks}
</head>`;
}

function productCard(product, reason) {
  const price = Number(product.price) || 0;
  const oldPrice = Number(product.oldPrice) || 0;
  const off = oldPrice > price ? Math.round((1 - price / oldPrice) * 100) : 0;
  const badge = off > 0 ? `<span class="city-product-badge">${off}% off</span>` : "";
  const oldPriceHtml = oldPrice > price ? ` <span class="city-product-old">${formatINR(oldPrice)}</span>` : "";
  return `        <a class="city-product-card" href="/product/${encodeURIComponent(product.id)}">
          <div class="city-product-top">
            <span class="city-product-emoji" aria-hidden="true">${escapeHtml(product.image || "\uD83C\uDF73")}</span>
            ${badge}
          </div>
          <h3 class="city-product-name">${escapeHtml(product.name)}</h3>
          <div class="city-product-price">${formatINR(price)}${oldPriceHtml}</div>
          <p class="city-product-reason">${escapeHtml(reason)}</p>
          <span class="city-product-cta">View product &#8594;</span>
        </a>`;
}

function renderCityPage(city, { cities, bySlug, regions, products, siteUrl }) {
  const url = `${siteUrl}/cities/${city.slug}`;
  const region = regions.find((r) => r.id === city.region);
  const regionName = region ? region.name : "India";
  const metaTitle = `Kitchen Equipment in ${city.name} \u2014 Local Guide & Essentials | KitchenPro`;
  const metaDescription = city.teaser;

  const productsById = new Map((products || []).map((p) => [Number(p.id), p]));
  const favorites = city.favorites
    .map(([productId, reason]) => ({ product: productsById.get(Number(productId)), reason }))
    .filter((item) => item.product);

  const productLdItems = favorites.map((item, i) => ({
    "@type": "ListItem",
    position: i + 1,
    item: {
      "@type": "Product",
      name: item.product.name,
      url: `${siteUrl}/product/${encodeURIComponent(item.product.id)}`,
      offers: {
        "@type": "Offer",
        price: String(item.product.price),
        priceCurrency: "INR",
        availability: Number(item.product.stock) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        url: `${siteUrl}/product/${encodeURIComponent(item.product.id)}`,
      },
    },
  }));

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
        { "@type": "ListItem", position: 2, name: "Cities", item: `${siteUrl}/cities` },
        { "@type": "ListItem", position: 3, name: city.name, item: url },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: metaTitle,
      description: metaDescription,
      url,
      inLanguage: "en-IN",
      isPartOf: { "@type": "WebSite", name: "KitchenPro", url: siteUrl },
      about: {
        "@type": "City",
        name: city.name,
        containedInPlace: { "@type": "AdministrativeArea", name: city.state },
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: city.faqs.map(([q, a]) => ({
        "@type": "Question",
        name: q,
        acceptedAnswer: { "@type": "Answer", text: a },
      })),
    },
  ];
  if (productLdItems.length) {
    jsonLd.push({ "@context": "https://schema.org", "@type": "ItemList", name: `Kitchen essentials for ${city.name}`, itemListElement: productLdItems });
  }

  const factsHtml = city.facts
    .map(([label, value]) => `        <div class="city-fact"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join("\n");

  const introHtml = city.intro.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n      ");
  const cultureHtml = city.culture.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n      ");

  const productsHtml = favorites.length
    ? favorites.map((item) => productCard(item.product, item.reason)).join("\n")
    : `        <p class="city-empty-note">Our catalogue is being refreshed. <a href="/products">Browse all products</a> to see what is available today.</p>`;

  const tipsHtml = city.tips
    .map(
      ([title, text], i) => `        <article class="city-tip-card">
          <span class="city-tip-num" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span>
          <h3>${escapeHtml(title)}</h3>
          <p>${escapeHtml(text)}</p>
        </article>`
    )
    .join("\n");

  const areasList = city.areas.map((a) => `<li>${escapeHtml(a)}</li>`).join("");
  const areaSentence = city.areas.length
    ? `including ${city.areas.slice(0, -1).join(", ")} and ${city.areas[city.areas.length - 1]}`
    : `across the city`;

  const faqHtml = city.faqs
    .map(
      ([q, a]) => `        <details class="city-faq-item">
          <summary>${escapeHtml(q)}</summary>
          <p>${escapeHtml(a)}</p>
        </details>`
    )
    .join("\n");

  const nearbyCities = (city.nearby || []).map((slug) => bySlug.get(slug)).filter(Boolean);
  const nearbyHtml = nearbyCities
    .map(
      (n) => `        <a class="city-nearby-card" href="/cities/${n.slug}">
          <span class="city-nearby-state">${escapeHtml(n.state)}</span>
          <h3>${escapeHtml(n.name)}</h3>
          <p>${escapeHtml(n.teaser)}</p>
          <span class="city-nearby-cta">Read the ${escapeHtml(n.name)} guide &#8594;</span>
        </a>`
    )
    .join("\n");

  return `${head({ title: metaTitle, description: metaDescription, canonical: url, jsonLd })}
<body class="city-page">
${renderHeader()}

${renderCategoryNav()}

${renderBreadcrumb([
    { name: "Home", href: "/" },
    { name: "Cities", href: "/cities" },
    { name: city.name },
  ])}

  <main>
    <section class="city-hero">
      <div class="container">
        <div class="city-hero-grid">
          <div class="city-hero-copy">
            <span class="city-hero-kicker">${escapeHtml(regionName)} &middot; City kitchen guide</span>
            <h1>Kitchen Equipment in ${escapeHtml(city.name)}</h1>
            <p class="city-hero-lead">${escapeHtml(city.teaser)}</p>
            <div class="city-hero-actions">
              <a href="/products" class="btn btn-secondary btn-lg">Shop Kitchen Essentials</a>
              <a href="#city-essentials" class="btn btn-outline btn-lg">Local Favourites</a>
            </div>
          </div>
          <aside class="city-hero-card" aria-label="${escapeHtml(city.name)} at a glance">
            <div class="city-hero-card-emoji" aria-hidden="true">&#127859;</div>
            <div class="city-hero-card-name">${escapeHtml(city.name)}</div>
            <div class="city-hero-card-state">${escapeHtml(city.state)}</div>
            <div class="city-hero-card-tag">${escapeHtml(city.tagline)}</div>
          </aside>
        </div>
      </div>
    </section>

    <section class="city-facts-band" aria-label="Kitchen facts for ${escapeHtml(city.name)}">
      <div class="container">
        <dl class="city-facts">
${factsHtml}
        </dl>
      </div>
    </section>

    <section class="city-section">
      <div class="container city-narrow">
        <div class="section-header">
          <h2 class="section-title">Inside ${escapeHtml(city.name)} kitchens</h2>
        </div>
        <div class="city-prose">
      ${introHtml}
        </div>
      </div>
    </section>

    <section class="city-section city-culture-section">
      <div class="container city-narrow">
        <article class="city-culture-card">
          <h2>${escapeHtml(city.culture.heading)}</h2>
      ${cultureHtml}
        </article>
      </div>
    </section>

    <section class="city-section city-essentials" id="city-essentials">
      <div class="container">
        <div class="section-header">
          <h2 class="section-title">Kitchen essentials for ${escapeHtml(city.name)} homes</h2>
        </div>
        <p class="city-section-lead">Four picks from the KitchenPro catalogue, chosen for the way ${escapeHtml(city.name)} cooks.</p>
        <div class="city-product-grid">
${productsHtml}
        </div>
        <p class="city-price-note">Prices are read live from our catalogue and can change with offers. GST (18%) is calculated at checkout.</p>
      </div>
    </section>

    <section class="city-section city-tips-section">
      <div class="container">
        <div class="section-header">
          <h2 class="section-title">Cooking and kitchen tips for ${escapeHtml(city.name)}</h2>
        </div>
        <div class="city-tips-grid">
${tipsHtml}
        </div>
      </div>
    </section>

    <section class="city-section city-areas-section">
      <div class="container city-narrow">
        <h2 class="section-title">Areas we deliver to in ${escapeHtml(city.name)}</h2>
        <p class="city-areas-text">KitchenPro is an online-only store, so there is no showroom to visit in ${escapeHtml(city.name)}. Orders are packed and sent by courier, and we deliver to homes and offices across ${escapeHtml(city.name)}, ${escapeHtml(areaSentence)}. Add your full address and PIN code at checkout and we will send your order to your door.</p>
        <ul class="city-areas-list" aria-label="Areas in ${escapeHtml(city.name)}">
          ${areasList}
        </ul>
        <div class="city-order-strip">
          <div class="city-order-item"><strong>Online-only store</strong><span>No walk-in showroom in ${escapeHtml(city.name)}</span></div>
          <div class="city-order-item"><strong>Free delivery</strong><span>On orders above ${formatINR(499)}</span></div>
          <div class="city-order-item"><strong>Easy returns</strong><span>7-day return policy</span></div>
          <div class="city-order-item"><strong>Clear pricing</strong><span>18% GST shown at checkout</span></div>
        </div>
      </div>
    </section>

    <section class="city-section city-faq-section">
      <div class="container city-narrow">
        <div class="section-header">
          <h2 class="section-title">${escapeHtml(city.name)} kitchen FAQs</h2>
        </div>
        <div class="city-faq-list">
${faqHtml}
        </div>
      </div>
    </section>

    <section class="city-section city-nearby-section">
      <div class="container">
        <div class="section-header">
          <h2 class="section-title">Kitchen guides for nearby cities</h2>
          <a href="/cities" class="section-link">All city guides &#8594;</a>
        </div>
        <div class="city-nearby-grid">
${nearbyHtml}
        </div>
      </div>
    </section>

    <section class="city-cta-band">
      <div class="container city-cta-inner">
        <div>
          <h2>Ready to equip your ${escapeHtml(city.name)} kitchen?</h2>
          <p>Browse cookware, appliances, knives, utensil sets, bakeware and storage, with delivery across India.</p>
        </div>
        <a href="/products" class="btn btn-secondary btn-lg">Shop All Products</a>
      </div>
    </section>
  </main>

${renderFooter({ bySlug })}

  <script src="/js/main.js?v=4"></script>
</body>
</html>
`;
}

const HUB_FAQS = [
  [
    "Does KitchenPro have a physical store in these cities?",
    "No. KitchenPro is an online-only store. The city guides are local cooking and shopping resources, not showroom listings, and orders are delivered by courier across India.",
  ],
  [
    "Are the products different for each city?",
    "No. Every product in the KitchenPro catalogue is available to order nationwide. Each city guide simply highlights the tools that best suit local cooking styles, kitchens and climates.",
  ],
  [
    "How long does delivery take to my city?",
    "Delivery time depends on your address and the courier partner's network. You will receive an order confirmation after checkout, and the courier moves the parcel from our dispatch point to your city.",
  ],
  [
    "What do delivery and returns cost?",
    "Delivery is free on orders above \u20B9499. GST of 18% is added to the subtotal at checkout, and the store offers a 7-day return policy.",
  ],
];

function renderCitiesHub({ cities, bySlug, regions, publishedAt, siteUrl }) {
  const url = `${siteUrl}/cities`;
  const metaTitle = "Kitchen Guides for Indian Cities \u2014 Cookware & Kitchen Tools | KitchenPro";
  const metaDescription =
    "Explore KitchenPro's city kitchen guides: local food culture, cooking tips, kitchen essentials and delivery FAQs for 30 cities across India.";
  const totalFaqs = cities.reduce((sum, c) => sum + c.faqs.length, 0);

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
        { "@type": "ListItem", position: 2, name: "Cities", item: url },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: metaTitle,
      description: metaDescription,
      url,
      inLanguage: "en-IN",
      isPartOf: { "@type": "WebSite", name: "KitchenPro", url: siteUrl },
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: cities.length,
        itemListElement: cities.map((c, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: `Kitchen guide for ${c.name}`,
          url: `${siteUrl}/cities/${c.slug}`,
        })),
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: HUB_FAQS.map(([q, a]) => ({
        "@type": "Question",
        name: q,
        acceptedAnswer: { "@type": "Answer", text: a },
      })),
    },
  ];

  const regionSections = regions
    .map((region) => {
      const regionCities = cities.filter((c) => c.region === region.id);
      if (!regionCities.length) return "";
      const tiles = regionCities
        .map(
          (c) => `        <a class="city-tile" href="/cities/${c.slug}">
          <span class="city-tile-state">${escapeHtml(c.state)}</span>
          <h3>${escapeHtml(c.name)}</h3>
          <p>${escapeHtml(c.teaser)}</p>
          <span class="city-tile-cta">Explore ${escapeHtml(c.name)} kitchen guide &#8594;</span>
        </a>`
        )
        .join("\n");
      return `    <section class="cities-region" id="region-${region.id}">
      <div class="container">
        <div class="section-header cities-region-header">
          <div>
            <h2 class="section-title">${escapeHtml(region.name)}</h2>
            <p class="cities-region-blurb">${escapeHtml(region.blurb)}</p>
          </div>
          <span class="cities-region-count">${regionCities.length} ${regionCities.length === 1 ? "city" : "cities"}</span>
        </div>
        <div class="cities-grid">
${tiles}
        </div>
      </div>
    </section>`;
    })
    .join("\n\n");

  const faqHtml = HUB_FAQS.map(
    ([q, a]) => `        <details class="city-faq-item">
          <summary>${escapeHtml(q)}</summary>
          <p>${escapeHtml(a)}</p>
        </details>`
  ).join("\n");

  return `${head({ title: metaTitle, description: metaDescription, canonical: url, jsonLd })}
<body class="cities-hub-page">
${renderHeader()}

${renderCategoryNav()}

${renderBreadcrumb([
    { name: "Home", href: "/" },
    { name: "Cities" },
  ])}

  <main>
    <section class="cities-hero">
      <div class="container">
        <span class="city-hero-kicker">KitchenPro city guides</span>
        <h1>Kitchen Guides for Cities Across India</h1>
        <p class="cities-hero-lead">Every Indian city cooks differently, and the right tools follow the food. Our city guides explore local kitchen culture, share practical cooking tips and point you to the cookware and appliances that fit daily life in each place.</p>
        <div class="cities-hero-actions">
          <a href="/products" class="btn btn-secondary btn-lg">Shop All Products</a>
          <a href="#all-cities" class="btn btn-outline btn-lg">Browse City Guides</a>
        </div>
        <div class="cities-stats">
          <div class="cities-stat"><strong>${cities.length}</strong><span>city guides</span></div>
          <div class="cities-stat"><strong>${regions.length}</strong><span>regions covered</span></div>
          <div class="cities-stat"><strong>${totalFaqs}</strong><span>city-specific FAQs</span></div>
          <div class="cities-stat"><strong>6</strong><span>kitchen categories</span></div>
        </div>
      </div>
    </section>

    <section class="city-section">
      <div class="container city-narrow">
        <div class="city-prose">
          <p>KitchenPro is an online-only store, so our city pages are not showroom listings. They are practical local guides. Each one starts with the food culture that shapes a city's kitchen, then looks at the equipment that makes everyday cooking easier there: a pressure cooker for the rajma and chole of Delhi, a mixer grinder for dosa batter in Bengaluru, a baking tray set for the sweet-making traditions of Bhubaneswar, or airtight jars for the humidity of Mumbai and Kochi.</p>
          <p>Your city guide also includes three local cooking tips, four questions local shoppers ask about delivery and ordering, and links to nearby cities. Every product in our catalogue is available to order nationwide, with free delivery on orders above ${formatINR(499)} and GST shown clearly at checkout. Choose your city below to start exploring.</p>
        </div>
      </div>
    </section>

    <div id="all-cities">
${regionSections}
    </div>

    <section class="city-section city-faq-section">
      <div class="container city-narrow">
        <div class="section-header">
          <h2 class="section-title">City guides and ordering FAQs</h2>
        </div>
        <div class="city-faq-list">
${faqHtml}
        </div>
      </div>
    </section>

    <section class="city-cta-band">
      <div class="container city-cta-inner">
        <div>
          <h2>Shop kitchen essentials from anywhere in India</h2>
          <p>Cookware, appliances, knives, utensils, bakeware and storage, delivered to your door.</p>
        </div>
        <a href="/products" class="btn btn-secondary btn-lg">Browse the Catalogue</a>
      </div>
    </section>
  </main>

${renderFooter({ bySlug })}

  <script src="/js/main.js?v=4"></script>
</body>
</html>
`;
}

module.exports = { renderCityPage, renderCitiesHub };
