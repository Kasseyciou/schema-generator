import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || "0.0.0.0";
const ROOT = new URL(".", import.meta.url).pathname;
const PUBLIC = join(ROOT, "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#36;/g, "$")
    .replace(/\s+/g, " ")
    .trim();
}

function getMeta(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["'][^>]*>`, "i")
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return decodeHtml(match[1]);
  }
  return "";
}

function decodeHtml(value) {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function titleFromHtml(html, fallbackUrl) {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  return decodeHtml(stripTags(h1 || title || fallbackUrl));
}

function mainContentHtml(html) {
  return html.match(/<main\b[^>]*>[\s\S]*?<\/main>/i)?.[0] || html.match(/<body\b[^>]*>[\s\S]*?<\/body>/i)?.[0] || html;
}

function hostBrand(url) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  if (host.includes("taiwanmobile")) return "台灣大哥大";
  return host.split(".")[0].replace(/^\w/, (char) => char.toUpperCase());
}

function sentenceNear(text, index, radius = 90) {
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + radius);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function skuToAnchor(sku) {
  return `#${sku.toLowerCase()}`;
}

function removeAlphaNumericSpaces(value) {
  return value
    .replace(/([\p{Script=Han}])\s+([A-Za-z0-9])/gu, "$1$2")
    .replace(/([A-Za-z0-9])\s+([\p{Script=Han}])/gu, "$1$2")
    .replace(/([A-Za-z0-9])\s+([A-Za-z0-9])/g, "$1$2")
    .replace(/([\p{Script=Han}])\s+([\p{Script=Han}])/gu, "$1$2")
    .replace(/([：:])\s+([+A-Za-z0-9])/g, "$1$2");
}

function cleanStringFields(value) {
  if (typeof value === "string") return removeAlphaNumericSpaces(value);
  if (Array.isArray(value)) return value.map(cleanStringFields);
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    cleanStringFields(item)
  ]));
}

function extractProducts(text, html, url, image, brand, pageDescription) {
  const products = [];
  const seen = new Set();
  const pattern = /(\d+)\s*日\s*(?:NT\$|\$|＄)?\s*([0-9,]+)\s*(上網吃到飽|吃到飽|[^。；，,]{0,16}上網)?/g;
  for (const match of text.matchAll(pattern)) {
    const days = match[1];
    const price = match[2].replace(/,/g, "");
    const key = `${days}-${price}`;
    if (seen.has(key) || Number(price) < 50) continue;
    seen.add(key);
    const suffix = match[3].trim();
    const detail = suffix ? `${days}日$${price} ${suffix}` : `${days}日$${price}`;
    products.push({
      "@type": "ListItem",
      "position": products.length + 1,
      "item": {
        "@type": "Product",
        "name": `${days}日`,
        "sku": `DAILY-${days}`,
        "image": image,
        "description": detail.endsWith("。") ? detail : `${detail}。`,
        "brand": {
          "@type": "Brand",
          "name": brand
        },
        "url": `${url}${skuToAnchor(`DAILY-${days}`)}`,
        "offers": {
          "@type": "Offer",
          "price": price,
          "priceCurrency": "TWD",
          "priceSpecification": {
            "@type": "UnitPriceSpecification",
            "price": price,
            "priceCurrency": "TWD",
            "unitText": `${days}日`
          },
          "availability": "https://schema.org/InStock"
        }
      }
    });
  }

  if (products.length) return products;

  const fallback = pageDescription || sentenceNear(text, Math.max(0, text.search(/方案|價格|優惠|服務|特色/)));
  const sku = "WEB-OFFER-1";
  return [{
    "@type": "ListItem",
    "position": 1,
    "item": {
      "@type": "Product",
      "name": titleFromHtml(html, url),
      "sku": sku,
      "image": image,
      "description": fallback || "依網頁內容提供的主要服務或商品資訊。",
      "brand": { "@type": "Brand", "name": brand },
      "url": `${url}${skuToAnchor(sku)}`,
      "offers": {
        "@type": "Offer",
        "priceCurrency": "TWD",
        "availability": "https://schema.org/InStock"
      }
    }
  }];
}

function extractBreadcrumb(html, url) {
  const host = new URL(url).origin;
  const twmBreadcrumb = extractTwmBreadcrumb(html, url);
  if (twmBreadcrumb.length) return twmBreadcrumb;

  const anchors = [...html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((match) => ({
      href: match[1],
      text: stripTags(match[2])
    }))
    .filter((item) => item.text && item.text.length <= 18 && !/^#|javascript:/i.test(item.href));
  const useful = anchors.filter((item) => /首頁|電信|漫遊|方案|預付|國際|旅遊|服務/.test(item.text));
  const picked = useful.length ? useful : anchors.slice(0, 4);
  return picked.slice(0, 4).map((item, index) => ({
    "@type": "ListItem",
    "position": index + 1,
    "name": item.text,
    "item": new URL(item.href, host).href
  }));
}

function extractTwmBreadcrumb(html, url) {
  const renderedList = html.match(/<ul[^>]+class=["'][^"']*v3-twm-breadcrumb[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i)?.[1] || "";
  const renderedItems = [...renderedList.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((match) => ({
      title: stripTags(match[2]),
      url: match[1]
    }));
  if (renderedItems.length) return toBreadcrumbList(renderedItems, url);

  const configMatch = html.match(/["']breadcrumb["']\s*:\s*(\[[\s\S]*?\])/);
  if (!configMatch) return [];

  try {
    const items = JSON.parse(configMatch[1]);
    return toBreadcrumbList(items.map((item) => ({
      title: item.title || item.name || "",
      url: item.url || item.href || "#"
    })), url);
  } catch {
    return [];
  }
}

function toBreadcrumbList(items, pageUrl) {
  const origin = new URL(pageUrl).origin;
  return items
    .filter((item) => item.title)
    .map((item, index) => ({
      "@type": "ListItem",
      "position": index + 1,
      "name": item.title,
      "item": item.url === "#" ? pageUrl : new URL(item.url, origin).href
    }));
}

function extractStructuredSteps(html) {
  return [...html.matchAll(/<h[1-6][^>]*>\s*((?:STEP|步驟)\s*[0-9一二三四五六七八九十]+)\s*<\/h[1-6]>\s*<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((match) => ({
      name: stripTags(match[1]),
      text: stripTags(match[2])
    }))
    .filter((step) => step.name && step.text);
}

function sectionAfterHeading(html, headingPattern, endPattern) {
  const startMatch = html.match(headingPattern);
  if (!startMatch?.index && startMatch?.index !== 0) return "";
  const start = startMatch.index;
  const rest = html.slice(start);
  const endMatch = rest.slice(startMatch[0].length).match(endPattern);
  if (!endMatch?.index && endMatch?.index !== 0) return rest;
  return rest.slice(0, startMatch[0].length + endMatch.index);
}

function makeHowTo(name, description, steps, brand) {
  return {
    "@type": "HowTo",
    "name": name,
    "description": description,
    "publisher": {
      "@type": "Organization",
      "name": brand
    },
    "step": steps.map((step, index) => ({
      "@type": "HowToStep",
      "position": index + 1,
      "name": step.name,
      "itemListElement": [{
        "@type": "HowToDirection",
        "text": step.text
      }]
    }))
  };
}

function extractRoamingHowTos(html, brand) {
  const howTos = [];
  const applicationSection = sectionAfterHeading(
    html,
    /<h3[^>]*>\s*申請方式\s*<\/h3>/i,
    /<h3[^>]*>\s*上網開通方式/i
  );

  const applicationCards = applicationSection.split(/<div[^>]+class=["'][^"']*how-to-card[^"']*["'][^>]*>/i).slice(1);
  applicationCards.forEach((card, index) => {
    const title = stripTags(card.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i)?.[1] || "");
    const steps = [...card.matchAll(/<div[^>]+class=["'][^"']*step[^"']*["'][^>]*>[\s\S]*?<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((match) => ({
        name: stripTags(match[1]),
        text: stripTags(match[2])
      }))
      .filter((step) => step.name && step.text);
    if (title && steps.length) {
      howTos.push(makeHowTo(`申請方式${index + 1}`, `${title}，只需${steps.length}個步驟即可完成`, steps, brand));
    }
  });

  const methodSection = sectionAfterHeading(
    html,
    /<h3[^>]*>\s*上網開通方式[\s\S]*?<\/h3>/i,
    /<h3[^>]*>\s*查詢及儲值/i
  );
  const methodCards = methodSection.split(/<div\s+class=["']card["'][^>]*>/i).slice(1);
  const methodSteps = methodCards.map((card) => {
    const title = stripTags(card.match(/<div[^>]+class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || "");
    const directions = [...card.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((match) => stripTags(match[1]))
      .filter(Boolean);
    return {
      name: title,
      text: directions.join("、")
    };
  }).filter((step) => step.name && step.text);

  if (methodSteps.length) {
    howTos.push(makeHowTo("上網開通方式", "手機撥打免費開通專線或發送免費開通簡訊", methodSteps, brand));
  }

  return howTos;
}

function extractHowTo(text, brand, html) {
  const roamingHowTos = extractRoamingHowTos(html, brand);
  if (roamingHowTos.length) {
    return {
      "@context": "https://schema.org",
      "@graph": roamingHowTos
    };
  }

  const structuredSteps = extractStructuredSteps(html);
  if (structuredSteps.length >= 2) {
    return {
      "@context": "https://schema.org",
      "@type": "HowTo",
      "name": "申請與啟用方式",
      "description": "依網頁內容整理的申請、購買或啟用流程。",
      "publisher": {
        "@type": "Organization",
        "name": brand
      },
      "step": structuredSteps.slice(0, 8).map((step, index) => ({
        "@type": "HowToStep",
        "position": index + 1,
        "name": step.name,
        "itemListElement": [{
          "@type": "HowToDirection",
          "text": step.text
        }]
      }))
    };
  }

  const stepLines = [...text.matchAll(/(?:STEP|步驟)\s*([0-9一二三四五六七八九十]+)\s*([^。]{6,80})/gi)]
    .map((match) => match[2].trim())
    .filter(Boolean);
  const activation = [...text.matchAll(/方式\s*([0-9一二三四五六七八九十]+)\s*([^。]{6,90})/g)]
    .map((match) => match[2].trim())
    .filter(Boolean);
  const lines = [...stepLines, ...activation].slice(0, 4);
  if (!lines.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "name": "申請與啟用方式",
    "description": "依網頁內容整理的申請、購買或啟用流程。",
    "publisher": {
      "@type": "Organization",
      "name": brand
    },
    "step": lines.map((line, index) => ({
      "@type": "HowToStep",
      "position": index + 1,
      "name": `STEP ${index + 1}`,
      "itemListElement": [{
        "@type": "HowToDirection",
        "text": line
      }]
    }))
  };
}

function scriptTag(json) {
  return `<script type="application/ld+json">\n${JSON.stringify(json, null, "\t")}\n</script>`;
}

function withoutContext(schema) {
  const { "@context": _context, ...rest } = schema;
  return rest;
}

function graphScript(schemas) {
  const graph = schemas.flatMap((schema) => schema["@graph"] || [schema]).map(withoutContext);
  return {
    "@context": "https://schema.org",
    "@graph": graph
  };
}

function validateJsonLd(scripts) {
  const issues = [];
  scripts.forEach((script, index) => {
    const json = script.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
    try {
      const parsed = JSON.parse(json);
      if (!parsed["@context"]) issues.push(`第 ${index + 1} 段缺少 @context`);
      if (!parsed["@type"] && !parsed["@graph"]) issues.push(`第 ${index + 1} 段缺少 @type 或 @graph`);
    } catch (error) {
      issues.push(`第 ${index + 1} 段 JSON 格式錯誤：${error.message}`);
    }
  });
  return issues;
}

function buildSchemas({ html, url }) {
  const contentHtml = mainContentHtml(html);
  const text = stripTags(contentHtml);
  const name = getMeta(html, "og:title") || titleFromHtml(html, url);
  const description = getMeta(html, "description") || getMeta(html, "og:description") || sentenceNear(text, 0, 160);
  const image = getMeta(html, "og:image") || new URL("/favicon.ico", url).href;
  const brand = hostBrand(url);
  const breadcrumbItems = extractBreadcrumb(html, url);
  const products = extractProducts(text, html, url, image, brand, description);

  const webpage = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": name,
    "description": description,
    "url": url,
    "breadcrumb": {
      "@type": "BreadcrumbList",
      "itemListElement": breadcrumbItems
    }
  };

  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": `${name}方案內容`,
    "numberOfItems": products.length,
    "itemListElement": products
  };

  const howTo = extractHowTo(text, brand, contentHtml);
  const schemas = cleanStringFields([webpage, itemList, ...(howTo ? [howTo] : [])]);
  const graph = graphScript(schemas);
  const scripts = [scriptTag(graph)];
  return {
    title: name,
    url,
    count: scripts.length,
    scripts,
    combined: scripts.join("\n"),
    issues: validateJsonLd(scripts)
  };
}

async function handleGenerate(request, response) {
  let body = "";
  for await (const chunk of request) body += chunk;
  const { url } = JSON.parse(body || "{}");
  if (!url || !/^https?:\/\//i.test(url)) {
    response.writeHead(400, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: "請輸入 http 或 https 開頭的網址。" }));
    return;
  }

  const page = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 Schema Script Generator"
    }
  });
  if (!page.ok) throw new Error(`抓取網頁失敗：HTTP ${page.status}`);
  const html = await page.text();
  const result = buildSchemas({ html, url });
  response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(result));
}

async function serveStatic(pathname, response) {
  const clean = pathname === "/" ? "/index.html" : pathname;
  const filePath = normalize(join(PUBLIC, clean));
  if (!filePath.startsWith(PUBLIC)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }
  const data = await readFile(filePath);
  response.writeHead(200, { "content-type": MIME[extname(filePath)] || "application/octet-stream" });
  response.end(data);
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);
    if (request.method === "GET" && url.pathname === "/healthz") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/generate") {
      await handleGenerate(request, response);
      return;
    }
    if (request.method === "GET") {
      await serveStatic(url.pathname, response);
      return;
    }
    response.writeHead(405);
    response.end("Method Not Allowed");
  } catch (error) {
    response.writeHead(500, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: error.message }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Schema Script Generator is running at http://${HOST}:${PORT}`);
});
