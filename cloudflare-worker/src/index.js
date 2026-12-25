// Olliebet AI Boekenschrijver — Cloudflare Worker
// Ontvangt een boek-opdracht van de frontend, roept Anthropic Claude aan,
// en geeft de gegenereerde tekst terug.
//
// ANTHROPIC_API_KEY wordt als Cloudflare-secret ingesteld:
//   wrangler secret put ANTHROPIC_API_KEY

const ALLOWED_ORIGINS = [
  "https://olliebet.nl",
  "https://www.olliebet.nl",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

const CLAUDE_MODEL = "claude-sonnet-4-5";
const GEMINI_MODEL = "gemini-3.5-flash-lite";

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") {
      return jsonResp({ error: "Alleen POST toegestaan" }, 405, origin);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResp({ error: "Ongeldige JSON" }, 400, origin);
    }

    if (!env.ANTHROPIC_API_KEY) {
      return jsonResp({ error: "Server mist ANTHROPIC_API_KEY" }, 500, origin);
    }

    const type = body.type || "boek";

    // Chat via Gemini (gratis tier)
    if (type === "chat") {
      const messages = Array.isArray(body.messages) ? body.messages : [];
      if (!messages.length) {
        return jsonResp({ error: "Ontbrekende messages" }, 400, origin);
      }
      if (!env.GEMINI_API_KEY) {
        return jsonResp({ error: "Server mist GEMINI_API_KEY" }, 500, origin);
      }
      try {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${env.GEMINI_API_KEY}`;
        const geminiResp = await fetch(geminiUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: bouwChatSystem() }],
            },
            contents: messages.map(m => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: String(m.content || "").slice(0, 2000) }],
            })),
            generationConfig: {
              maxOutputTokens: 4096, // ruim, want denkstappen kunnen meetellen
              temperature: 0.7,
            },
          }),
        });
        if (!geminiResp.ok) {
          const errText = await geminiResp.text();
          return jsonResp({ error: `Gemini: ${geminiResp.status} ${errText.slice(0, 400)}` }, 502, origin);
        }
        const data = await geminiResp.json();
        const tekst = (data.candidates?.[0]?.content?.parts || [])
          .map(p => p.text || "")
          .join("")
          .trim();
        if (!tekst) {
          return jsonResp({ error: "Gemini gaf geen tekst terug", raw: data }, 502, origin);
        }
        return jsonResp({ tekst, usage: data.usageMetadata }, 200, origin);
      } catch (err) {
        return jsonResp({ error: `Fout bij aanroepen Gemini: ${err.message}` }, 500, origin);
      }
    }

    let systemPrompt, userContent, maxTokens;

    if (type === "bakken-suggesties") {
      const { zoek } = body;
      if (!zoek || !String(zoek).trim()) {
        return jsonResp({ error: "Ontbrekende zoekterm" }, 400, origin);
      }
      systemPrompt = bouwBakkenSuggestiesSystem();
      userContent = [{ type: "text", text: bouwBakkenSuggestiesUser(String(zoek).trim()) }];
      maxTokens = 600;
    } else if (type === "recept") {
      const { naam, uitleg, zoek } = body;
      if (!naam || !String(naam).trim()) {
        return jsonResp({ error: "Ontbrekende naam" }, 400, origin);
      }
      systemPrompt = bouwReceptSystem();
      userContent = [{ type: "text", text: bouwReceptUser({ naam: String(naam).trim(), uitleg: String(uitleg || "").trim(), zoek: String(zoek || "").trim() }) }];
      maxTokens = 2000;
    } else {
      const { genre, leeftijd, hoofdpersonen, bijpersonen, onderwerp, bladzijdes, plaatjes } = body;
      if (!genre || !hoofdpersonen || !onderwerp || !bladzijdes) {
        return jsonResp({ error: "Ontbrekende velden" }, 400, origin);
      }
      systemPrompt = bouwSystemPrompt(genre, leeftijd);
      userContent = bouwUserContent({ genre, leeftijd, hoofdpersonen, bijpersonen, onderwerp, bladzijdes, plaatjes });
      // Claude Sonnet 4.5 ondersteunt max 8192 output tokens per response.
      // Grofweg ~350 tokens per bladzijde als ruwe schatting.
      maxTokens = Math.min(8192, Math.max(1024, bladzijdes * 350));
    }

    try {
      const claudeResp = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: CLAUDE_MODEL,
          max_tokens: maxTokens,
          system: systemPrompt,
          messages: [{ role: "user", content: userContent }],
        }),
      });

      if (!claudeResp.ok) {
        const errText = await claudeResp.text();
        return jsonResp({ error: `Claude: ${claudeResp.status} ${errText.slice(0, 400)}` }, 502, origin);
      }

      const data = await claudeResp.json();
      const tekst = (data.content || [])
        .filter(c => c.type === "text")
        .map(c => c.text)
        .join("\n\n");

      if (!tekst) {
        return jsonResp({
          error: "Claude gaf geen tekst terug",
          raw: data,
        }, 502, origin);
      }

      return jsonResp({ tekst, usage: data.usage }, 200, origin);
    } catch (err) {
      return jsonResp({ error: `Fout bij aanroepen Claude: ${err.message}` }, 500, origin);
    }
  },
};

function bouwSystemPrompt(genre, leeftijd) {
  const leeftijdNum = parseInt(leeftijd, 10);
  const leeftijdRegel = (leeftijdNum && leeftijdNum >= 3 && leeftijdNum <= 99)
    ? `\n\nBELANGRIJK — doelgroep: de lezer is ${leeftijdNum} jaar oud. Pas hier je taalgebruik, zinslengte, woordkeuze en thema's op aan:
- 3-6 jaar: zeer korte zinnen, heel eenvoudige woorden, veel herhaling, geen enge of volwassen onderwerpen.
- 7-9 jaar: korte zinnen, bekende woorden, duidelijke structuur, veel actie en humor, niets te eng.
- 10-13 jaar: iets langere zinnen, grotere woordenschat, meer spanning en diepgang mogelijk.
- 14-17 jaar: volwassener taalgebruik, complexere emoties, uitdagende thema's — maar nog steeds geschikt voor tieners.
- 18+: volle literaire taal, alle thema's en nuance mogelijk.`
    : "";
  const basis = `Je bent een ervaren Nederlandse schrijver die boeken schrijft op maat. Je schrijft in natuurlijk, levendig Nederlands. Je gebruikt dialoog, beschrijvingen en een duidelijke verhaalstructuur met hoofdstukken. Gebruik Markdown-opmaak: # voor de boektitel, ## voor hoofdstuktitels.${leeftijdRegel}`;
  if (genre.id === "leerzaam") {
    return `${basis}

Je schrijft nu een LEERZAAM boek. Taalgebruik moet geschikt zijn voor alle leeftijden: duidelijk, concreet, met voorbeelden. Leg stap voor stap uit. Gebruik korte paragrafen en koppen. Vermijd jargon of leg het meteen uit. Begin met een boeiende inleiding en eindig met een samenvatting.`;
  }
  if (genre.id === "avontuur") {
    return `${basis}

Je schrijft nu een AVONTUURLIJK boek voor kinderen van 7 tot 13 jaar. Taal moet eenvoudig maar levendig zijn. Veel actie, humor, cliffhangers aan het eind van hoofdstukken. Hoofdpersonen zijn moedig maar maken ook fouten. Geen geweld dat te heftig is voor kinderen, geen seksuele inhoud.`;
  }
  if (genre.id === "thriller") {
    return `${basis}

Je schrijft nu een THRILLER voor jongeren van 13 tot 17 jaar. Spanning, mysterie, verrassende wendingen. Taal mag volwassener zijn maar blijft toegankelijk. Mag intens zijn, maar vermijd expliciet grafisch geweld of seksuele inhoud die ongeschikt is voor tieners.`;
  }
  if (genre.id === "roman") {
    return `${basis}

Je schrijft nu een LITERAIRE ROMAN voor volwassenen (18+). Diepgang, karakterontwikkeling, emotie, realisme. Taal mag rijk en genuanceerd zijn. Thema's zoals liefde, verlies, identiteit mogen uitgewerkt worden met de nuance die bij volwassenen past.`;
  }
  return basis;
}

function bouwUserContent({ genre, leeftijd, hoofdpersonen, bijpersonen, onderwerp, bladzijdes, plaatjes }) {
  const leeftijdNum = parseInt(leeftijd, 10);
  const leeftijdZin = (leeftijdNum && leeftijdNum >= 3 && leeftijdNum <= 99)
    ? `voor een lezer van ${leeftijdNum} jaar oud`
    : `voor ${genre.leeftijd}`;
  const tekstPrompt = `Schrijf een ${genre.naam.toLowerCase()}-boek ${leeftijdZin}.

HOOFDPERSONEN:
${hoofdpersonen}

BIJPERSONEN:
${bijpersonen || "(geen)"}

ONDERWERP / PLOT:
${onderwerp}

GEWENSTE LENGTE: ongeveer ${bladzijdes} bladzijdes (${bladzijdes * 300} woorden). Verdeel het boek in hoofdstukken van passende lengte. Begin met een pakkende titel bovenaan.

Schrijf het hele boek in één keer. Gebruik Markdown: # voor de titel, ## voor hoofdstukken.`;

  const content = [];
  if (Array.isArray(plaatjes) && plaatjes.length > 0) {
    let plaatjesToegevoegd = 0;
    for (const p of plaatjes.slice(0, 5)) {
      if (!p.dataUrl || typeof p.dataUrl !== "string") continue;
      const match = p.dataUrl.match(/^data:(image\/[a-zA-Z]+);base64,(.+)$/);
      if (!match) continue;
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: match[1],
          data: match[2],
        },
      });
      content.push({
        type: "text",
        text: `↑ Dit is PLAATJE ${plaatjesToegevoegd + 1}.`,
      });
      plaatjesToegevoegd++;
    }
    const markerLijst = Array.from({ length: plaatjesToegevoegd }, (_, i) => `[PLAATJE ${i + 1}]`).join(", ");
    content.push({
      type: "text",
      text: `Hierboven zie je ${plaatjesToegevoegd} plaatje${plaatjesToegevoegd === 1 ? "" : "s"} genummerd van 1 tot ${plaatjesToegevoegd}.

BELANGRIJK over de plaatjes:
- Gebruik ze als visuele referentie: beschrijf personages, plekken of voorwerpen zoals ze op de plaatjes staan.
- Verdeel de plaatjes over het hele boek: zet elke marker (${markerLijst}) op een plek waar hij logisch past bij wat er op dat moment in het verhaal gebeurt.
- Zet de marker ALTIJD op een eigen regel (lege regel ervoor en erna), bijvoorbeeld:

  Lotte opende de deur van de hut.

  [PLAATJE 1]

  Binnen was het donker en stoffig.

- Gebruik ELKE plaatje-marker precies één keer. Niet herhalen, niet overslaan.
- Verzin GEEN eigen markers of andere plaatjes dan deze ${plaatjesToegevoegd}.

${tekstPrompt}`,
    });
  } else {
    content.push({ type: "text", text: tekstPrompt });
  }
  return content;
}

// ── Chatbot ────────────────────────────────────────────────────────

function bouwChatSystem() {
  return `Je bent de vriendelijke chatbot van olliebet.nl, een persoonlijke site met apps voor boeken en recepten.
Olivier is de eigenaar van de site. Hij is pescetarisch (eet vis, geen vlees).

Richtlijnen:
- Antwoord ALLEEN in het Nederlands, tenzij de gebruiker duidelijk in een andere taal begint.
- Houd antwoorden kort en concreet (meestal 1-5 zinnen; langer alleen als het echt nodig is).
- Je mag helpen met: bakken, koken, recepten, vragen over de site, algemene vragen, weetjes.
- Als het om een recept gaat waar vlees in zit: bied een pescetarische alternatief aan (bijv. zalm i.p.v. kip).
- Gebruik metrische maten (gram, ml, °C).
- Geef geen medisch, juridisch of financieel advies — verwijs dan naar een professional.
- Wees warm en behulpzaam, maar niet overdreven enthousiast.`;
}

// ── Bakken (recepten) ─────────────────────────────────────────────

function bouwBakkenSuggestiesSystem() {
  return `Je bent een ervaren Nederlandse bakker en banketbakker.
Je stelt varianten voor op basis van wat de gebruiker zoekt.

BELANGRIJK:
- Antwoord ALLEEN in het Nederlands.
- Geef 6 tot 8 concrete varianten die bij het zoekwoord passen (populaire én originele).
- Formaat: één variant per regel, als "- Naam: korte uitleg (max 12 woorden)".
- Alleen de lijst. Geen inleiding, geen slotzin, geen koppen, geen nummering, geen emoji's.
- Namen zijn concreet (bv. "Citroencake met glazuur", niet "Cake 1").`;
}

function bouwBakkenSuggestiesUser(zoek) {
  return `Zoekwoord: "${zoek}".

Geef 6 tot 8 lekkere varianten die hierbij passen, als:
- Naam: korte uitleg
- Naam: korte uitleg
...`;
}

function bouwReceptSystem() {
  return `Je bent een ervaren Nederlandse bakker en recepten-auteur.
Je schrijft duidelijke, bruikbare recepten voor thuisbakkers.

BELANGRIJK:
- Antwoord ALLEEN in het Nederlands.
- Gebruik metrisch (gram, ml, °C) en gewone keukenmaten (el, tl).
- Houd je aan dit markdown-formaat:
  # <naam van het recept>

  **Tijd:** <bereiding> · **Oven:** <°C> · **Porties:** <aantal>

  ## Ingrediënten
  - <hoeveelheid> <ingrediënt>
  - ...

  ## Bereiding
  1. <stap>
  2. <stap>
  ...

  ## Tips
  - <tip>
  - <tip>

- Geen inleidend verhaal, geen nawoord. Alleen bovenstaand recept.
- Realistische hoeveelheden en tijden. Reken je porties na.`;
}

function bouwReceptUser({ naam, uitleg, zoek }) {
  const extras = [];
  if (uitleg) extras.push(`Korte omschrijving: ${uitleg}`);
  if (zoek && zoek.toLowerCase() !== naam.toLowerCase()) extras.push(`Gezocht via: "${zoek}"`);
  return `Schrijf een recept voor: ${naam}.
${extras.join("\n")}

Houd je aan het voorgeschreven markdown-formaat (titel, meta-regel, Ingrediënten, Bereiding, Tips).`;
}

function jsonResp(obj, status, origin) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...corsHeaders(origin),
    },
  });
}
