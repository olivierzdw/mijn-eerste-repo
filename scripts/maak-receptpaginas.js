// Maakt voor elk recept een eigen pagina (recepten/<id>/index.html), een
// overzicht (recepten/index.html) en sitemap.xml.
// Draait vanzelf bij elke deploy. Zelf proberen: node scripts/maak-receptpaginas.js
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SITE = "https://www.olliebet.nl";
global.window = {};
require(path.join(ROOT, "data", "bakken-recepten.js"));
const recepten = window.BAKKEN_BIBLIOTHEEK;

const CATEGORIEEN = {
  voorgerecht: "Voorgerechten", hoofdgerecht: "Hoofdgerechten", dessert: "Toetjes", pasta: "Pasta en deeg",
  pizza: "Pizza", hartig: "Hartig", brood: "Brood", koekjes: "Koekjes", cake: "Cake", taart: "Taart",
  muffins: "Muffins en cupcakes", pannenkoeken: "Pannenkoeken en wafels", kerst: "Kerst",
};

const esc = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const inline = t => esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\*([^*]+)\*/g, "<i>$1</i>");
const plat = t => t.replace(/\*+/g, "").trim();

function ontleed(r) {
  const uit = { meta: [], secties: [] };
  let sectie = null;
  for (const ruw of r.markdown.split("\n")) {
    const s = ruw.trim();
    if (!s || s.startsWith("# ")) continue;
    if (s.startsWith("## ")) { sectie = { kop: s.slice(3), regels: [] }; uit.secties.push(sectie); continue; }
    if (!sectie) { uit.meta.push(s); continue; }
    if (s.startsWith("### ")) sectie.regels.push({ soort: "h3", tekst: s.slice(4) });
    else if (/^[-*] /.test(s)) sectie.regels.push({ soort: "ul", tekst: s.slice(2) });
    else if (/^\d+\.\s/.test(s)) sectie.regels.push({ soort: "ol", tekst: s.replace(/^\d+\.\s/, "") });
    else sectie.regels.push({ soort: "p", tekst: s });
  }
  return uit;
}

function regelsNaarHtml(regels) {
  let html = "", open = null;
  for (const { soort, tekst } of regels) {
    const lijst = soort === "ul" || soort === "ol" ? soort : null;
    if (open && open !== lijst) { html += `</${open}>\n`; open = null; }
    if (lijst && !open) { html += `<${lijst}>\n`; open = lijst; }
    html += lijst ? `<li>${inline(tekst)}</li>\n` : `<${soort}>${inline(tekst)}</${soort}>\n`;
  }
  return html + (open ? `</${open}>\n` : "");
}

// Alleen invullen als de tijd eenduidig is, zoals "1u 15min".
function isoTijd(meta) {
  const m = ((meta.match(/\*\*Tijd:\*\* ([^·]*)/) || [])[1] || "").trim().match(/^(?:(\d+)\s*u)?\s*(?:(\d+)\s*min)?$/);
  return m && (m[1] || m[2]) ? `PT${m[1] ? m[1] + "H" : ""}${m[2] ? m[2] + "M" : ""}` : undefined;
}

function pagina({ titel, beschrijving, url, inhoud, data }) {
  const json = data ? `\n  <script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>` : "";
  return `<!DOCTYPE html>
<html lang="nl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(titel)}</title>
  <meta name="description" content="${esc(beschrijving)}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${esc(titel)}" />
  <meta property="og:description" content="${esc(beschrijving)}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:locale" content="nl_NL" />
  <link rel="stylesheet" href="/recept.css?v=1" />${json}
</head>
<body>
  <nav><a href="/">Olliebet</a><a href="/recepten/">Alle recepten</a></nav>
  <main>
${inhoud}
  </main>
</body>
</html>
`;
}

const link = r => `<li><a href="/recepten/${r.id}/">${esc(r.emoji || "🍰")} ${esc(r.naam)}</a></li>`;
const doel = path.join(ROOT, "recepten");
fs.rmSync(doel, { recursive: true, force: true });

for (const r of recepten) {
  if (!/^[a-z0-9-]+$/.test(r.id)) throw new Error(`Ongeldig id: ${r.id}`);
  if (!CATEGORIEEN[r.categorie]) throw new Error(`Onbekende categorie: ${r.categorie} (${r.id})`);
  const { meta, secties } = ontleed(r);
  const url = `${SITE}/recepten/${r.id}/`;
  const vind = kop => (secties.find(s => s.kop.startsWith(kop)) || { regels: [] }).regels;
  const metaTekst = meta.join(" · ");
  const zelfde = recepten.filter(x => x.categorie === r.categorie);
  const i = zelfde.indexOf(r);
  const meer = zelfde.slice(i + 1).concat(zelfde.slice(0, i)).slice(0, 4);
  const data = {
    "@context": "https://schema.org", "@type": "Recipe",
    name: r.naam, description: r.beschrijving, url, inLanguage: "nl",
    author: { "@type": "Organization", name: "Olliebet" },
    recipeCategory: CATEGORIEEN[r.categorie], keywords: (r.tags || []).join(", "),
    totalTime: isoTijd(metaTekst),
    recipeYield: ((metaTekst.match(/\*\*Porties:\*\* ([^·]*)/) || [])[1] || "").trim() || undefined,
    recipeIngredient: vind("Ingrediënten").filter(x => x.soort === "ul").map(x => plat(x.tekst)),
    recipeInstructions: vind("Bereiding").filter(x => x.soort === "ol").map(x => ({ "@type": "HowToStep", text: plat(x.tekst) })),
  };
  if (!data.recipeIngredient.length || !data.recipeInstructions.length) throw new Error(`Recept onvolledig: ${r.id}`);
  const inhoud = `<article>
<h1>${esc(r.naam)}</h1>
<p class="intro">${esc(r.beschrijving)}</p>
<p class="meta">${metaTekst.split("·").map(x => `<span>${inline(x.trim())}</span>`).join("")}</p>
${secties.map(s => `<h2>${esc(s.kop)}</h2>\n${regelsNaarHtml(s.regels)}`).join("")}</article>
<section>
<h2>Meer ${esc(CATEGORIEEN[r.categorie].toLowerCase())}</h2>
<ul class="kaarten">${meer.map(link).join("")}</ul>
</section>`;
  fs.mkdirSync(path.join(doel, r.id), { recursive: true });
  fs.writeFileSync(path.join(doel, r.id, "index.html"),
    pagina({ titel: `${r.naam} – recept | Olliebet`, beschrijving: `${r.beschrijving} Recept met ingrediënten, stappen en tips.`, url, inhoud, data }));
}

const overzicht = `<h1>Alle ${recepten.length} recepten</h1>
<p class="intro">Bakken en koken zonder vlees. Kies een soort of blader door de lijst.</p>
<p class="soorten">${Object.entries(CATEGORIEEN).map(([k, n]) => `<a href="#${k}">${n}</a>`).join("")}</p>
${Object.entries(CATEGORIEEN).map(([k, n]) => `<h2 id="${k}">${n}</h2>
<ul class="kaarten">${recepten.filter(r => r.categorie === k).map(link).join("\n")}</ul>`).join("\n")}`;
fs.writeFileSync(path.join(doel, "index.html"), pagina({
  titel: `Alle ${recepten.length} recepten zonder vlees | Olliebet`,
  beschrijving: "Blader door alle recepten van Olliebet: brood, taart, soep, pasta, vis en vegetarische gerechten.",
  url: `${SITE}/recepten/`, inhoud: overzicht }));

const urls = ["/", "/recepten/", ...recepten.map(r => `/recepten/${r.id}/`)];
fs.writeFileSync(path.join(ROOT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${SITE}${u}</loc></url>`).join("\n")}
</urlset>
`);
console.log(`${recepten.length} receptpagina's gemaakt`);
