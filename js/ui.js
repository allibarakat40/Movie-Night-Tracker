import { genreNames } from "./catalog.js";
import { backdropUrl, posterUrl } from "./api.js";

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatRating(value) {
  const rating = Number(value) || 0;
  if (!rating) return "NR";
  return rating.toFixed(1);
}

export function formatDate(value) {
  if (!value) return "Unknown";
  const [year, month, day] = String(value).split("-");
  if (!year || !month || !day) return year || "Unknown";
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function hueFromId(id) {
  return Math.abs(Number(id) || 1) % 360;
}

export function artMarkup(movie, { backdrop = false, alt = "" } = {}) {
  const hue = hueFromId(movie.id);
  const src = backdrop ? backdropUrl(movie.backdropPath) : posterUrl(movie.posterPath);
  const title = escapeHtml(movie.title);
  const label = alt ? escapeHtml(alt) : "";
  if (!src) {
    return `<div class="art${backdrop ? " art-wide" : ""}" style="--hue:${hue}"><span>${title}</span></div>`;
  }
  return `<div class="art has-image${backdrop ? " art-wide" : ""}" style="--hue:${hue}">
    <img src="${escapeHtml(src)}" alt="${label}" loading="lazy" data-fallback="1" />
    <span class="art-fallback-title">${title}</span>
  </div>`;
}

export function movieCard(movie, { saved = false } = {}) {
  const genres = genreNames(movie.genreIds).slice(0, 2).join(" · ");
  const year = movie.year || "—";
  return `<article class="movie-card">
    <a class="movie-card-link" href="#movie/${movie.id}">
      ${artMarkup(movie)}
      <div class="movie-card-body">
        <h3>${escapeHtml(movie.title)}</h3>
        <p class="movie-meta">${escapeHtml(year)} · ${escapeHtml(genres)}</p>
        <p class="rating"><span class="visually-hidden">Rating</span><span aria-hidden="true">★</span> ${formatRating(movie.rating)}</p>
      </div>
    </a>
    <button class="icon-btn" type="button" data-save-id="${movie.id}" data-save-style="compact" aria-pressed="${saved ? "true" : "false"}" aria-label="${saved ? "Remove from watchlist" : "Add to watchlist"}: ${escapeHtml(movie.title)}">
      ${saved ? "Saved" : "Save"}
    </button>
  </article>`;
}

export function skeletonCards(count = 8) {
  return `<div class="movie-grid">${Array.from({ length: count }, () => '<div class="skeleton-card" aria-hidden="true"></div>').join("")}</div>`;
}

export function emptyState({ title, text, actionHref = "", actionLabel = "" }) {
  const action = actionHref
    ? `<a class="btn btn-ghost" href="${escapeHtml(actionHref)}">${escapeHtml(actionLabel)}</a>`
    : "";
  return `<div class="empty-state">
    <span class="empty-mark" aria-hidden="true"></span>
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(text)}</p>
    ${action}
  </div>`;
}

export function errorState(message) {
  return `<div class="notice notice-error" role="alert">
    <p>${escapeHtml(message)}</p>
    <button class="btn btn-ghost" type="button" data-retry>Try again</button>
  </div>`;
}

let toastTimer = 0;

export function toast(message) {
  const node = document.querySelector("#toast");
  if (!node) return;
  node.textContent = message;
  node.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node.classList.remove("is-visible"), 2800);
}

export function bindImageFallback(root = document) {
  root.querySelectorAll("img[data-fallback]").forEach((image) => {
    image.addEventListener("error", () => {
      image.closest(".art")?.classList.remove("has-image");
      image.remove();
    }, { once: true });
  });
}
