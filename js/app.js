import {
  browseMovies,
  getCandidates,
  getDemoCatalogue,
  getMovie,
  getPopular,
  getTrending,
  isTmdbLive,
  probeTmdb,
  searchMovies,
} from "./api.js";
import {
  authErrorMessage,
  getUser,
  loginAccount,
  logoutAccount,
  onUser,
  registerAccount,
  startAuth,
  validateAccount,
} from "./auth.js";
import { GENRES, MOODS, OCCASIONS, PREFERENCES, findMood, findOccasion, findPreference, genreName } from "./catalog.js";
import { firebaseState, initFirebase } from "./firebase.js";
import { createLocalId, createSession, getSession, saveParticipant, subscribeSession } from "./group.js";
import { buildDiscoverParams, rankForGroup, rankMovies, summarizeGroup } from "./matcher.js";
import {
  artMarkup,
  bindImageFallback,
  emptyState,
  errorState,
  escapeHtml,
  formatDate,
  formatRating,
  movieCard,
  skeletonCards,
  toast,
} from "./ui.js";
import { findSaved, getWatchlist, isSaved, onWatchlist, setWatchlistUser, toggleWatch } from "./watchlist.js";

const movieCache = new Map();
const discoverState = {
  key: "",
  page: 1,
  totalPages: 1,
  totalResults: 0,
  items: [],
  loading: false,
};
let lastMatch = null;
let groupUnsub = () => {};
let groupToken = 0;
let routeToken = 0;

function remember(movies) {
  (movies || []).forEach((movie) => {
    if (movie?.id) movieCache.set(Number(movie.id), movie);
  });
}

function parseRoute() {
  const raw = (location.hash || "#home").replace(/^#/, "");
  const [path, query = ""] = raw.split("?");
  const [name = "home", id = ""] = path.split("/").filter(Boolean);
  return { name, id, params: new URLSearchParams(query) };
}

function showView(name) {
  const view = ["signin", "register", "profile"].includes(name) ? "account" : name;
  document.querySelectorAll(".view").forEach((section) => {
    section.hidden = section.dataset.view !== view;
  });
  const titles = {
    home: "Movie Night Matcher",
    discover: "Discover · Movie Night Matcher",
    movie: "Movie · Movie Night Matcher",
    matcher: "Movie Matcher",
    group: "Group movie night · Movie Night Matcher",
    watchlist: "Watchlist · Movie Night Matcher",
    signin: "Sign in · Movie Night Matcher",
    register: "Register · Movie Night Matcher",
    profile: "Profile · Movie Night Matcher",
  };
  document.title = titles[name] || titles.home;
}

function updateNav(name) {
  const current = name === "group" ? "matcher" : name;
  document.querySelectorAll("[data-nav]").forEach((link) => {
    if (link.dataset.nav === current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  const toggle = document.querySelector(".nav-toggle");
  const panel = document.querySelector("#primary-menu");
  toggle?.setAttribute("aria-expanded", "false");
  panel?.classList.remove("is-open");
}

function localPersonId() {
  let id = localStorage.getItem("mnm-local-id");
  if (!id) {
    id = createLocalId();
    localStorage.setItem("mnm-local-id", id);
  }
  return id;
}

function myParticipantId() {
  return getUser()?.uid || localPersonId();
}

function cards(movies, { rail = false } = {}) {
  remember(movies);
  if (!movies.length) return "";
  const html = movies.map((movie) => movieCard(movie, { saved: isSaved(movie.id) })).join("");
  return `<div class="${rail ? "rail" : "movie-grid"}">${html}</div>`;
}

function paintSaveButtons() {
  document.querySelectorAll("[data-save-id]").forEach((button) => {
    const saved = isSaved(button.dataset.saveId);
    const full = button.dataset.saveStyle === "full";
    const title = movieCache.get(Number(button.dataset.saveId))?.title || "this movie";
    button.textContent = full ? (saved ? "Remove from watchlist" : "Add to watchlist") : (saved ? "Saved" : "Save");
    button.setAttribute("aria-pressed", String(saved));
    button.setAttribute("aria-label", `${saved ? "Remove from watchlist" : "Add to watchlist"}: ${title}`);
  });
}

function choiceButtons(name, options, selected) {
  return options.map((option) => `
    <label class="choice">
      <input type="radio" name="${name}" value="${escapeHtml(option.id)}" ${String(option.id) === String(selected) ? "checked" : ""} />
      ${escapeHtml(option.label)}
    </label>
  `).join("");
}

function mountStaticControls() {
  document.querySelector("#mood-choices").innerHTML = choiceButtons("mood", MOODS, "happy");
  document.querySelector("#genre-choices").innerHTML = choiceButtons(
    "genre",
    [{ id: "any", label: "Any genre" }, ...GENRES.map((genre) => ({ id: genre.id, label: genre.name }))],
    "any",
  );
  document.querySelector("#preference-choices").innerHTML = choiceButtons("preference", PREFERENCES, "popular");
  document.querySelector("#occasion-choices").innerHTML = choiceButtons("occasion", OCCASIONS, "friends");

  const icons = {
    28: "M13 2 4 14h7l-1 8 9-12h-7l1-8z",
    35: "M8 10h.01M16 10h.01M8 15c1.2 1 2.6 1.6 4 1.6S14.8 16 16 15",
    12: "M4 16l5-12 3 7 3-7 5 12",
    16: "m12 3 1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z",
    10749: "M12 19s-7-4.4-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 4.6-7 9-7 9z",
    878: "M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M4 12h16",
    18: "M5 18V6h4l3 8 3-8h4v12",
    27: "M15 3a7 7 0 1 0 6 10",
    53: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z",
    99: "M6 4h12v16H6zM9 8h6M9 12h6",
  };
  document.querySelector("#home-genres").innerHTML = GENRES.map((genre) => `
    <li>
      <a class="genre-card" href="#discover?genre=${genre.id}">
        <span class="genre-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${icons[genre.id] || "M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0"}"/></svg></span>
        <span>${escapeHtml(genre.name)}</span>
      </a>
    </li>
  `).join("");

  const filters = document.querySelector("#genre-filters");
  filters.innerHTML = [{ id: "", name: "All" }, ...GENRES].map((genre) => `
    <button class="chip" type="button" data-genre-filter="${genre.id}" aria-pressed="${genre.id === "" ? "true" : "false"}">${escapeHtml(genre.name)}</button>
  `).join("");
}

function renderAuthControls(user) {
  const slot = document.querySelector("#nav-auth");
  if (!slot) return;
  if (user) {
    slot.innerHTML = `
      <a class="nav-user" href="#profile">${escapeHtml(user.name)}</a>
      <button class="btn btn-ghost" id="logout-btn" type="button">Sign out</button>
    `;
  } else {
    slot.innerHTML = `
      <a class="btn btn-ghost" href="#register">Register</a>
      <a class="btn btn-sign-in" href="#signin">Sign In</a>
    `;
  }
}

function renderStatus() {
  const banner = document.querySelector("#status-banner");
  const { status, tested } = firebaseState();
  if (sessionStorage.getItem("mnm-hide-status")) {
    banner.hidden = true;
    banner.innerHTML = "";
    return;
  }
  const notes = [];
  if (!isTmdbLive()) notes.push("Demo catalogue — add a TMDB key in config.js for live movies, posters, and trailers.");
  if (tested && status !== "ready") notes.push("Accounts and shared nights are in local demonstration mode until Firebase is configured and the connection test passes.");
  if (!notes.length) {
    banner.hidden = true;
    banner.innerHTML = "";
    return;
  }
  banner.hidden = false;
  banner.innerHTML = `<span>${escapeHtml(notes.join(" "))}</span><button type="button" id="dismiss-status">Dismiss</button>`;
}

function readPrefs(form) {
  const data = new FormData(form);
  return {
    mood: data.get("mood") || "happy",
    genre: data.get("genre") || "any",
    preference: data.get("preference") || "popular",
    occasion: data.get("occasion") || "friends",
  };
}

function matchMarkup(rows, { relaxed = false } = {}) {
  remember(rows.map((row) => row.movie));
  if (!rows.length) {
    return emptyState({
      title: "No close match",
      text: "Try a broader genre or a different mood. The current brief filtered the catalogue too tightly.",
    });
  }
  return `
    ${relaxed ? "<p>These are the closest titles in the current catalogue. Adjust a choice if you want a tighter fit.</p>" : ""}
    <ol class="match-list">
      ${rows.map((row) => `
        <li class="match-row">
          <a href="#movie/${row.movie.id}">${artMarkup(row.movie, { alt: row.movie.title })}</a>
          <div>
            <p class="score-pill">Match ${row.score}</p>
            <h3><a href="#movie/${row.movie.id}">${escapeHtml(row.movie.title)}</a></h3>
            <p class="movie-meta">${escapeHtml(row.movie.year || "—")} · ★ ${formatRating(row.movie.rating)}</p>
            <ul class="reason-list">
              ${row.reasons.map((reason) => `
                <li>
                  <strong>${escapeHtml(reason.label)}.</strong>
                  ${escapeHtml(reason.text)}
                  ${reason.points ? `<span>${reason.points > 0 ? "+" : ""}${reason.points}</span>` : ""}
                </li>
              `).join("")}
            </ul>
          </div>
        </li>
      `).join("")}
    </ol>
  `;
}

async function renderHome(token) {
  const slots = ["#home-trending", "#home-popular", "#home-featured", "#hero-stage"];
  slots.slice(0, 3).forEach((selector) => {
    document.querySelector(selector).innerHTML = skeletonCards(4);
  });
  try {
    const [trending, popularPage] = await Promise.all([getTrending(), getPopular(1)]);
    if (token !== routeToken) return;
    const popular = popularPage.results || [];
    const source = isTmdbLive() ? popular : getDemoCatalogue();
    const featured = rankMovies(source, {
      mood: "relaxed",
      genre: "any",
      preference: "rated",
      occasion: "solo",
    }, 8);
    document.querySelector("#home-trending").innerHTML = cards(trending.slice(0, 10), { rail: true });
    document.querySelector("#home-popular").innerHTML = cards(popular.slice(0, 10), { rail: true });
    document.querySelector("#home-featured").innerHTML = cards(featured.map((row) => row.movie), { rail: true });
    const stage = trending.slice(0, 3);
    remember(stage);
    document.querySelector("#hero-stage").innerHTML = stage.map((movie) => artMarkup(movie)).join("");
    bindImageFallback(document.querySelector("#view-home"));
  } catch (error) {
    if (token !== routeToken) return;
    document.querySelector("#home-trending").innerHTML = errorState(error.message || "Movies could not be loaded.");
  }
}

function discoverKey(route) {
  return `${route.params.get("q") || ""}|${route.params.get("genre") || ""}|${route.params.get("sort") || "popularity"}`;
}

function syncDiscoverControls(route) {
  const query = route.params.get("q") || "";
  const genre = route.params.get("genre") || "";
  const sort = route.params.get("sort") || "popularity";
  document.querySelector("#discover-query").value = query;
  document.querySelector("#sort-select").value = sort === "rating" ? "rating" : "popularity";
  document.querySelectorAll("[data-genre-filter]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.genreFilter === genre));
  });
}

async function fetchDiscoverPage(route, page) {
  const query = (route.params.get("q") || "").trim();
  const genre = route.params.get("genre") || "";
  const sort = route.params.get("sort") === "rating" ? "rating" : "popularity";
  if (query) {
    const result = await searchMovies(query, page);
    let results = result.results || [];
    if (genre) results = results.filter((movie) => movie.genreIds.includes(Number(genre)));
    results.sort((a, b) => (sort === "rating" ? b.rating - a.rating : b.popularity - a.popularity));
    return { ...result, results };
  }
  return browseMovies({ genre, sort, page });
}

function paintDiscover() {
  const grid = document.querySelector("#discover-grid");
  const more = document.querySelector("#load-more");
  const count = document.querySelector("#discover-count");
  if (!discoverState.items.length) {
    grid.innerHTML = emptyState({
      title: "No movies found",
      text: "Try another title or clear the genre filter.",
      actionHref: "#discover",
      actionLabel: "Clear search",
    });
    more.hidden = true;
    count.textContent = "";
    return;
  }
  grid.innerHTML = cards(discoverState.items);
  bindImageFallback(grid);
  const shown = discoverState.items.length;
  count.textContent = discoverState.totalResults
    ? `Showing ${shown} of ${discoverState.totalResults.toLocaleString()}`
    : `${shown} movies`;
  more.hidden = discoverState.page >= discoverState.totalPages;
  more.disabled = false;
  more.textContent = "Load more";
}

async function renderDiscover(token, route) {
  syncDiscoverControls(route);
  const key = discoverKey(route);
  discoverState.key = key;
  discoverState.page = 1;
  discoverState.loading = true;
  document.querySelector("#discover-grid").innerHTML = skeletonCards(8);
  document.querySelector("#load-more").hidden = true;
  try {
    const result = await fetchDiscoverPage(route, 1);
    if (token !== routeToken || discoverState.key !== key) return;
    discoverState.items = result.results || [];
    discoverState.page = result.page || 1;
    discoverState.totalPages = result.totalPages || 1;
    discoverState.totalResults = result.totalResults || discoverState.items.length;
    paintDiscover();
  } catch (error) {
    if (token !== routeToken) return;
    document.querySelector("#discover-grid").innerHTML = errorState(error.message || "Search failed.");
  } finally {
    discoverState.loading = false;
  }
}

async function renderMovie(token, id) {
  const root = document.querySelector("#movie-root");
  root.innerHTML = skeletonCards(1);
  try {
    const movie = await getMovie(id);
    if (token !== routeToken) return;
    remember([movie, ...(movie.similar || [])]);
    const saved = isSaved(movie.id);
    root.innerHTML = `
      <div class="detail-hero">${artMarkup(movie, { backdrop: true })}</div>
      <article class="detail-layout">
        <div class="detail-poster">${artMarkup(movie, { alt: movie.title })}</div>
        <div class="detail-copy">
          <p class="eyebrow">Movie details</p>
          <h2>${escapeHtml(movie.title)}</h2>
          <ul class="detail-stats">
            <li><span>Rating</span><strong>★ ${formatRating(movie.rating)}</strong></li>
            <li><span>Released</span><strong>${escapeHtml(formatDate(movie.releaseDate))}</strong></li>
            <li><span>Runtime</span><strong>${movie.runtime ? `${movie.runtime} min` : "Not listed"}</strong></li>
            <li><span>Votes</span><strong>${Number(movie.voteCount || 0).toLocaleString()}</strong></li>
          </ul>
          <ul class="tag-list">${(movie.genres || []).map((genre) => `<li>${escapeHtml(genre.name || genreName(genre.id))}</li>`).join("")}</ul>
          <p>${escapeHtml(movie.overview)}</p>
          <div class="hero-actions">
            <button class="btn btn-primary" type="button" data-save-id="${movie.id}" data-save-style="full" aria-pressed="${saved}">
              ${saved ? "Remove from watchlist" : "Add to watchlist"}
            </button>
            <a class="btn btn-ghost" href="#discover">Back to discover</a>
          </div>
          ${movie.trailerKey ? `
            <div class="trailer">
              <iframe src="https://www.youtube-nocookie.com/embed/${escapeHtml(movie.trailerKey)}" title="Trailer for ${escapeHtml(movie.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
            </div>
          ` : `<p class="movie-meta">${isTmdbLive() ? "No trailer is listed for this title." : "Trailers appear when a TMDB key is connected."}</p>`}
        </div>
      </article>
      <div class="section-heading">
        <h2>Similar movies</h2>
      </div>
      ${(movie.similar || []).length ? cards(movie.similar) : emptyState({ title: "No similar titles", text: "The catalogue does not have a close neighbour for this film yet." })}
    `;
    bindImageFallback(root);
    document.title = `${movie.title} · Movie Night Matcher`;
  } catch (error) {
    if (token !== routeToken) return;
    root.innerHTML = errorState(error.message || "That movie could not be opened.");
  }
}

async function runMatcher(form) {
  const results = document.querySelector("#match-results");
  const button = form.querySelector("button[type='submit']");
  const prefs = readPrefs(form);
  button.disabled = true;
  results.innerHTML = `<p class="eyebrow">Your matches</p>${skeletonCards(3)}`;
  try {
    let pool = await getCandidates(buildDiscoverParams(prefs));
    let ranked = rankMovies(pool, prefs);
    if (ranked.length < 4) {
      pool = isTmdbLive() ? await getCandidates({ sort_by: "popularity.desc", include_adult: false, "vote_count.gte": 100 }) : getDemoCatalogue();
      ranked = rankMovies(pool, prefs);
    }
    lastMatch = { prefs, ranked, relaxed: ranked.every((row) => row.score < 36) };
    results.innerHTML = `
      <p class="eyebrow">Your matches</p>
      <h3>${escapeHtml(summaryLine(prefs))}</h3>
      ${matchMarkup(ranked, { relaxed: lastMatch.relaxed })}
    `;
    bindImageFallback(results);
  } catch (error) {
    results.innerHTML = errorState(error.message || "Matching failed.");
  } finally {
    button.disabled = false;
  }
}

function summaryLine(prefs) {
  const mood = findMood(prefs.mood)?.label || "Any mood";
  const genre = prefs.genre === "any" ? "any genre" : genreName(prefs.genre);
  const preference = findPreference(prefs.preference)?.label || "Any preference";
  const occasion = findOccasion(prefs.occasion)?.label || "Any occasion";
  return `${mood} · ${genre} · ${preference} · ${occasion}`;
}

function renderMatcher() {
  const results = document.querySelector("#match-results");
  if (!lastMatch) return;
  results.innerHTML = `
    <p class="eyebrow">Your matches</p>
    <h3>${escapeHtml(summaryLine(lastMatch.prefs))}</h3>
    ${matchMarkup(lastMatch.ranked, { relaxed: lastMatch.relaxed })}
  `;
  bindImageFallback(results);
}

function personLabel(id) {
  const user = getUser();
  if (user && id === user.uid) return user.name;
  return "";
}

function groupIntro() {
  const { status } = firebaseState();
  const note = document.querySelector("#group-mode-note");
  if (status === "ready") {
    note.textContent = "Signed-in friends can open the same code and save their own preferences. The recommendation uses every response.";
  } else {
    note.textContent = "Local demonstration mode: codes stay in this browser. Add more than one person on this device to preview how a group match works. Shared nights across phones need Firebase.";
  }
}

function sessionShell(session) {
  const remote = Boolean(session.remote);
  const me = session.participants.find((person) => person.id === myParticipantId());
  const prefs = me || { name: getUser()?.name || "", mood: "happy", genre: "any", preference: "popular", occasion: "friends" };
  const shared = summarizeGroup(session.participants);
  return `
    <div class="stack">
      <div class="panel code-banner">
        <div>
          <p class="eyebrow">${remote ? "Shared session" : "Local demonstration"}</p>
          <h3>Session code</h3>
        </div>
        <strong>${escapeHtml(session.code)}</strong>
        <button class="btn btn-ghost" type="button" data-copy-code="${escapeHtml(session.code)}">Copy code</button>
      </div>
      <form class="panel stack" id="group-form">
        <h3>${me ? "Update your preferences" : "Add your preferences"}</h3>
        <label class="field">Your name
          <input name="name" required maxlength="40" value="${escapeHtml(prefs.name || "")}" />
        </label>
        <fieldset>
          <legend>Mood</legend>
          <div class="choice-grid">${choiceButtons("mood", MOODS, prefs.mood || "happy")}</div>
        </fieldset>
        <fieldset>
          <legend>Genre</legend>
          <div class="choice-grid">${choiceButtons("genre", [{ id: "any", label: "Any genre" }, ...GENRES.map((genre) => ({ id: genre.id, label: genre.name }))], prefs.genre || "any")}</div>
        </fieldset>
        <fieldset>
          <legend>Movie preference</legend>
          <div class="choice-grid">${choiceButtons("preference", PREFERENCES, prefs.preference || "popular")}</div>
        </fieldset>
        <fieldset>
          <legend>Viewing occasion</legend>
          <div class="choice-grid">${choiceButtons("occasion", OCCASIONS, prefs.occasion || "friends")}</div>
        </fieldset>
        <button class="btn btn-primary" type="submit">Save preferences</button>
        ${remote ? "" : "<p>On this device, saving a different name adds another person to the session. Use the same name again to update that person.</p>"}
      </form>
      <div class="panel">
        <h3>Group preferences</h3>
        ${session.participants.length ? `
          <table class="people-table">
            <thead><tr><th>Name</th><th>Mood</th><th>Genre</th><th>Preference</th><th>Occasion</th></tr></thead>
            <tbody>
              ${session.participants.map((person) => `
                <tr>
                  <td>${escapeHtml(person.name)}</td>
                  <td>${escapeHtml(findMood(person.mood)?.label || "—")}</td>
                  <td>${escapeHtml(person.genre === "any" ? "Any" : genreName(person.genre))}</td>
                  <td>${escapeHtml(findPreference(person.preference)?.label || "—")}</td>
                  <td>${escapeHtml(findOccasion(person.occasion)?.label || "—")}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
          <p>${shared.length ? `Common ground: ${shared.map((item) => item.name).join(", ")}.` : "No genre is shared yet. The matcher will look for the closest compromise."}</p>
        ` : `<p>Nobody has saved a preference yet.</p>`}
      </div>
      <div class="panel" id="group-picks">
        <p class="eyebrow">Recommendations</p>
        ${session.participants.length ? skeletonCards(2) : emptyState({ title: "Waiting for preferences", text: "Save at least one person's choices to score the group list." })}
      </div>
    </div>
  `;
}

async function fillGroupPicks(session, token) {
  const slot = document.querySelector("#group-picks");
  if (!slot || !session.participants.length) return;
  try {
    let pool = [];
    if (!isTmdbLive()) {
      pool = getDemoCatalogue();
    } else {
      const shared = summarizeGroup(session.participants);
      const requests = [
        getCandidates({ sort_by: "popularity.desc", include_adult: false, "vote_count.gte": 120 }),
      ];
      if (shared[0]) {
        requests.push(getCandidates({
          with_genres: String(shared[0].id),
          sort_by: "vote_average.desc",
          include_adult: false,
          "vote_count.gte": 80,
        }));
      }
      const lists = await Promise.all(requests);
      const seen = new Set();
      pool = lists.flat().filter((movie) => {
        if (seen.has(movie.id)) return false;
        seen.add(movie.id);
        return true;
      });
    }
    if (token !== groupToken) return;
    const ranked = rankForGroup(pool, session.participants);
    slot.innerHTML = `
      <p class="eyebrow">Recommendations</p>
      <h3>Films for this group</h3>
      ${matchMarkup(ranked)}
    `;
    bindImageFallback(slot);
  } catch (error) {
    if (token !== groupToken) return;
    slot.innerHTML = errorState(error.message || "Group recommendations failed.");
  }
}

function paintSession(session) {
  const token = ++groupToken;
  document.querySelector("#group-root").innerHTML = sessionShell(session);
  fillGroupPicks(session, token);
}

function lobbyMarkup(message = "") {
  return `
    <div class="matcher-layout">
      <form class="panel stack" id="create-night">
        <h3>Create a movie night</h3>
        <p>${escapeHtml(message || "You will get a six-character code to share.")}</p>
        <label class="field">Your name
          <input name="hostName" required maxlength="40" value="${escapeHtml(getUser()?.name || "")}" />
        </label>
        <button class="btn btn-primary" type="submit">Create session</button>
      </form>
      <form class="panel stack" id="join-night">
        <h3>Join with a code</h3>
        <label class="field">Session code
          <input name="code" required minlength="6" maxlength="6" autocapitalize="characters" placeholder="AB12CD" />
        </label>
        <button class="btn btn-primary" type="submit">Join session</button>
      </form>
    </div>
  `;
}

async function renderGroup(route) {
  groupUnsub();
  groupUnsub = () => {};
  groupIntro();
  const root = document.querySelector("#group-root");
  const code = (route.id || "").toUpperCase();
  if (!code) {
    root.innerHTML = lobbyMarkup();
    return;
  }
  root.innerHTML = skeletonCards(2);
  try {
    const session = await getSession(code);
    if (!session) {
      root.innerHTML = lobbyMarkup("That code is not on this browser. In local mode, only codes created here can be opened.");
      return;
    }
    paintSession(session);
    groupUnsub = subscribeSession(code, (next) => paintSession(next));
  } catch (error) {
    root.innerHTML = `${errorState("That session could not be opened. Sign in if this is a shared Firebase movie night.")}${lobbyMarkup()}`;
    console.warn(error);
  }
}

function renderWatchlist() {
  const note = document.querySelector("#watchlist-note");
  const user = getUser();
  const { status } = firebaseState();
  note.textContent = user && status === "ready"
    ? "Saved to your account and synced with Firestore."
    : "Saved in this browser for guest use. Sign in after configuring Firebase to sync a personal list.";
  const movies = getWatchlist();
  const root = document.querySelector("#watchlist-root");
  root.innerHTML = movies.length
    ? cards(movies)
    : emptyState({
        title: "Your watchlist is empty",
        text: "Save a film from Discover, a recommendation, or a movie page.",
        actionHref: "#discover",
        actionLabel: "Discover movies",
      });
  bindImageFallback(root);
}

function accountField(id, label, type, autocomplete, value = "") {
  return `
    <label class="field" for="${id}">${label}
      <input id="${id}" name="${id}" type="${type}" autocomplete="${autocomplete}" value="${escapeHtml(value)}" required />
    </label>
    <p class="field-error" id="${id}-error"></p>
  `;
}

function renderAccount(route) {
  const root = document.querySelector("#account-root");
  const user = getUser();
  const { status } = firebaseState();
  if (route.name === "profile") {
    if (!user) {
      location.hash = "signin";
      return;
    }
    root.innerHTML = `
      <article class="account-card">
        <p class="eyebrow">Profile</p>
        <h2>${escapeHtml(user.name)}</h2>
        <p>${escapeHtml(user.email)}</p>
        <p>Your watchlist ${status === "ready" ? "syncs with Firestore while you are signed in." : "is waiting for a verified Firebase connection."}</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="#watchlist">Open watchlist</a>
          <button class="btn btn-ghost" id="logout-btn" type="button">Sign out</button>
        </div>
      </article>
    `;
    return;
  }

  const mode = route.name === "register" ? "register" : "signin";
  const firebaseNote = status === "ready"
    ? "Use the email and password for your Movie Night Matcher account."
    : status === "invalid"
      ? "The Firebase key in config.js did not pass the connection test. You can keep browsing as a guest."
      : "Firebase is not configured, so registration is unavailable. Guest watchlists stay in this browser.";
  root.innerHTML = `
    <article class="account-card">
      <p class="eyebrow">Account</p>
      <h2>${mode === "register" ? "Create an account" : "Sign in"}</h2>
      <p>${escapeHtml(firebaseNote)}</p>
      <form id="account-form" class="form-grid" novalidate>
        ${mode === "register" ? accountField("name", "Name", "text", "nickname") : ""}
        ${accountField("email", "Email", "email", "email")}
        ${accountField("password", "Password", "password", mode === "register" ? "new-password" : "current-password")}
        ${mode === "register" ? accountField("confirm", "Confirm password", "password", "new-password") : ""}
        <p class="field-error" id="form-error" role="alert"></p>
        <button class="btn btn-primary" type="submit" ${status === "ready" ? "" : "disabled"}>${mode === "register" ? "Register" : "Sign in"}</button>
      </form>
      <p>${mode === "register"
        ? `<a class="text-link" href="#signin">Already have an account? Sign in</a>`
        : `<a class="text-link" href="#register">Need an account? Register</a>`}</p>
      <a class="btn btn-ghost" href="#home">Continue as guest</a>
    </article>
  `;
  if (status !== "ready") {
    const button = root.querySelector("button[type='submit']");
    button.disabled = false;
    button.dataset.blocked = "firebase";
  }
}

async function renderRoute() {
  const token = ++routeToken;
  const route = parseRoute();
  const known = ["home", "discover", "movie", "matcher", "group", "watchlist", "signin", "register", "profile"];
  if (!known.includes(route.name)) {
    location.hash = "home";
    return;
  }
  showView(route.name);
  updateNav(route.name);
  if (route.name === "home") await renderHome(token);
  if (route.name === "discover") await renderDiscover(token, route);
  if (route.name === "movie") await renderMovie(token, route.id);
  if (route.name === "matcher") renderMatcher();
  if (route.name === "group") await renderGroup(route);
  if (route.name === "watchlist") renderWatchlist();
  if (["signin", "register", "profile"].includes(route.name)) renderAccount(route);
  paintSaveButtons();
}

function setDiscoverHash(updates) {
  const route = parseRoute();
  const params = route.name === "discover" ? route.params : new URLSearchParams();
  Object.entries(updates).forEach(([key, value]) => {
    if (value) params.set(key, value);
    else params.delete(key);
  });
  const query = params.toString();
  location.hash = query ? `discover?${query}` : "discover";
}

function showFieldErrors(errors) {
  document.querySelectorAll(".field-error").forEach((node) => {
    node.textContent = "";
  });
  Object.entries(errors).forEach(([key, message]) => {
    const node = document.querySelector(`#${key}-error`) || document.querySelector("#form-error");
    if (node) node.textContent = message;
  });
}

async function onAccountSubmit(form) {
  const mode = parseRoute().name === "register" ? "register" : "signin";
  const values = {
    mode,
    name: form.name?.value || "",
    email: form.email.value,
    password: form.password.value,
    confirm: form.confirm?.value || "",
  };
  const errors = validateAccount(values);
  if (Object.keys(errors).length) {
    showFieldErrors(errors);
    return;
  }
  if (firebaseState().status !== "ready") {
    showFieldErrors({ form: "Create a Firebase project, add the web config to config.js, and reload. The connection is tested before accounts are enabled." });
    return;
  }
  const button = form.querySelector("button[type='submit']");
  button.disabled = true;
  try {
    if (mode === "register") await registerAccount(values);
    else await loginAccount(values);
    toast(mode === "register" ? "Account created." : "Signed in.");
    location.hash = "profile";
  } catch (error) {
    showFieldErrors({ form: authErrorMessage(error) });
  } finally {
    button.disabled = false;
  }
}

function bindEvents() {
  document.querySelector(".nav-toggle")?.addEventListener("click", () => {
    const toggle = document.querySelector(".nav-toggle");
    const open = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!open));
    document.querySelector("#primary-menu").classList.toggle("is-open", !open);
  });

  document.querySelector("#primary-menu")?.addEventListener("click", (event) => {
    if (event.target.closest("a")) updateNav(parseRoute().name);
  });

  document.querySelector("#hero-search")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = document.querySelector("#hero-query").value.trim();
    if (!query) {
      toast("Type a movie title to search.");
      return;
    }
    location.hash = `discover?q=${encodeURIComponent(query)}`;
  });

  document.querySelector("#discover-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    setDiscoverHash({ q: document.querySelector("#discover-query").value.trim() });
  });

  document.querySelector("#genre-filters")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-genre-filter]");
    if (!button) return;
    setDiscoverHash({ genre: button.dataset.genreFilter });
  });

  document.querySelector("#sort-select")?.addEventListener("change", (event) => {
    setDiscoverHash({ sort: event.target.value === "popularity" ? "" : event.target.value });
  });

  document.querySelector("#load-more")?.addEventListener("click", async () => {
    if (discoverState.loading || discoverState.page >= discoverState.totalPages) return;
    const button = document.querySelector("#load-more");
    const route = parseRoute();
    discoverState.loading = true;
    button.disabled = true;
    button.textContent = "Loading…";
    try {
      const result = await fetchDiscoverPage(route, discoverState.page + 1);
      const seen = new Set(discoverState.items.map((movie) => movie.id));
      discoverState.items = discoverState.items.concat((result.results || []).filter((movie) => !seen.has(movie.id)));
      discoverState.page += 1;
      discoverState.totalPages = result.totalPages || discoverState.totalPages;
      paintDiscover();
    } catch (error) {
      toast(error.message || "Could not load more movies.");
      button.disabled = false;
      button.textContent = "Load more";
    } finally {
      discoverState.loading = false;
    }
  });

  document.querySelector("#matcher-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    runMatcher(event.currentTarget);
  });

  document.body.addEventListener("click", async (event) => {
    const save = event.target.closest("[data-save-id]");
    const retry = event.target.closest("[data-retry]");
    const dismiss = event.target.closest("#dismiss-status");
    const logout = event.target.closest("#logout-btn");
    const copy = event.target.closest("[data-copy-code]");

    if (dismiss) {
      sessionStorage.setItem("mnm-hide-status", "1");
      renderStatus();
    }

    if (logout) {
      try {
        if (firebaseState().status === "ready") await logoutAccount();
        toast("Signed out.");
        location.hash = "home";
      } catch (error) {
        toast(authErrorMessage(error));
      }
    }

    if (copy) {
      const code = copy.dataset.copyCode;
      try {
        await navigator.clipboard.writeText(code);
        toast("Code copied.");
      } catch {
        toast(`Code: ${code}`);
      }
    }

    if (retry) {
      const routeName = parseRoute().name;
      if (routeName === "matcher") runMatcher(document.querySelector("#matcher-form"));
      else renderRoute();
    }

    if (save) {
      const id = Number(save.dataset.saveId);
      const movie = movieCache.get(id) || findSaved(id);
      if (!movie) return;
      try {
        const saved = await toggleWatch(movie);
        toast(saved ? `${movie.title} saved to your watchlist.` : `${movie.title} removed from your watchlist.`);
        paintSaveButtons();
        if (parseRoute().name === "watchlist") renderWatchlist();
      } catch (error) {
        toast(error.message || "The watchlist could not be updated.");
      }
    }
  });

  document.body.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.id === "account-form") {
      event.preventDefault();
      onAccountSubmit(form);
    }
    if (form.id === "create-night") {
      event.preventDefault();
      const hostName = form.hostName.value.trim();
      if (hostName.length < 2) {
        toast("Enter your name to create a session.");
        return;
      }
      if (firebaseState().status === "ready" && !getUser()) {
        toast("Sign in before creating a shared movie night.");
        location.hash = "signin";
        return;
      }
      try {
        const session = await createSession({
          hostId: myParticipantId(),
          hostName,
        });
        toast(session.remote ? "Shared session created." : "Local demonstration session created.");
        location.hash = `group/${session.code}`;
      } catch (error) {
        toast(error.message || "The session could not be created.");
      }
    }
    if (form.id === "join-night") {
      event.preventDefault();
      const code = form.code.value.trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) {
        toast("Enter the six-character session code.");
        return;
      }
      if (firebaseState().status === "ready" && !getUser()) {
        toast("Sign in before joining a shared movie night.");
        location.hash = "signin";
        return;
      }
      location.hash = `group/${code}`;
    }
    if (form.id === "group-form") {
      event.preventDefault();
      const code = parseRoute().id.toUpperCase();
      const name = form.name.value.trim();
      if (name.length < 2) {
        toast("Enter a name with at least 2 characters.");
        return;
      }
      const prefs = readPrefs(form);
      try {
        const existing = await getSession(code);
        let id = myParticipantId();
        if (existing && !existing.remote) {
          const byName = existing.participants.find((person) => person.name.toLowerCase() === name.toLowerCase());
          if (byName) id = byName.id;
          else if (existing.participants.some((person) => person.id === id)) id = createLocalId();
        }
        const session = await saveParticipant(code, { id, name, ...prefs });
        toast("Preferences saved.");
        paintSession(session);
      } catch (error) {
        toast(error.message || "Those preferences could not be saved.");
      }
    }
  });

  window.addEventListener("mnm:tmdb-live", renderStatus);

  window.addEventListener("hashchange", () => {
    renderRoute();
  });
}

async function main() {
  mountStaticControls();
  bindEvents();
  renderAuthControls(null);
  await probeTmdb();
  await initFirebase();
  await startAuth();
  onUser(async (user) => {
    await setWatchlistUser(user);
    renderAuthControls(user);
    const route = parseRoute();
    paintSaveButtons();
    if (route.name === "watchlist") renderWatchlist();
    if (user && (route.name === "signin" || route.name === "register")) location.hash = "profile";
    if (!user && route.name === "profile") location.hash = "signin";
  });
  onWatchlist(() => paintSaveButtons());
  renderStatus();
  if (!location.hash) location.hash = "home";
  else renderRoute();
}

main();
