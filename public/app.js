const form = document.querySelector("#schema-form");
const input = document.querySelector("#url-input");
const output = document.querySelector("#output");
const statusBox = document.querySelector("#status");
const summary = document.querySelector("#summary");
const copyButton = document.querySelector("#copy-button");
const currentYear = document.querySelector("#current-year");
const generateButton = document.querySelector("#generate-button");
const generateButtonText = generateButton.querySelector(".button-text");
const outputOverlay = document.querySelector("#output-overlay");
const copyToast = document.querySelector("#copy-toast");
const MIN_LOADING_MS = 1400;
let toastTimer;

currentYear.textContent = new Date().getFullYear();

function setStatus(text, tone = "") {
  statusBox.textContent = text;
  statusBox.className = `status ${tone}`;
}

function setLoading(isLoading) {
  generateButton.disabled = isLoading;
  input.disabled = isLoading;
  statusBox.classList.toggle("loading", isLoading);
  outputOverlay.classList.toggle("visible", isLoading);
  generateButtonText.textContent = isLoading ? "讀取中" : "產生";
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function copyToClipboard(text) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  output.focus();
  output.select();
  output.setSelectionRange(0, text.length);
  const copied = document.execCommand("copy");
  output.setSelectionRange(0, 0);
  output.blur();
  if (!copied) throw new Error("複製失敗，請手動選取內容複製。");
}

function showCopyToast() {
  window.clearTimeout(toastTimer);
  copyToast.classList.add("visible");
  toastTimer = window.setTimeout(() => {
    copyToast.classList.remove("visible");
  }, 5200);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setLoading(true);
  setStatus("正在讀取網頁並產生 schema...");
  summary.textContent = "";
  output.value = "";
  copyButton.disabled = true;

  try {
    const [response] = await Promise.all([
      fetch("/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: input.value.trim() })
      }),
      wait(MIN_LOADING_MS)
    ]);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "產生失敗");

    output.value = data.combined;
    copyButton.disabled = false;
    const checkText = data.issues.length ? `需注意：${data.issues.join("；")}` : "本機 JSON-LD 格式檢查通過";
    setStatus(checkText, data.issues.length ? "warn" : "ok");
    summary.textContent = `已產生 ${data.count} 組 schema script：${data.title}`;
  } catch (error) {
    setStatus(error.message, "warn");
  } finally {
    window.setTimeout(() => setLoading(false), 180);
  }
});

copyButton.addEventListener("click", async () => {
  try {
    await copyToClipboard(output.value);
    setStatus("已複製到剪貼簿", "ok");
    showCopyToast();
  } catch (error) {
    setStatus(error.message, "warn");
  }
});
