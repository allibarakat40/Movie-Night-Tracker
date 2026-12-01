import { DEMO_MOVIES } from "./demo-data.js";
import { genreName } from "./catalog.js";

const IMAGE_BASE = "https://image.tmdb.org/t/p";
let live = false;
let probed = false;
let lastProbeAt = 0;
const PROBE_RETRY_MS = 10000;

export function isTmdbLive() {
  return live;
}

function configKey() {
  const key = window.APP_CONFIG?.tmdbApiKey?.trim() || "";
  if (!key || /your_tmdb/i.test(key) || key.length < 12) return "";
  return key;
}

function withGenreNames(movie) {
  return {
    ...movie,
    genres: (movie.genreIds || []).map((id) => ({
      id: Number(id),
      name: genreName(id),
    })),
  };
}

function mapTmdbMovie(movie) {
  const releaseDate = movie.release_date || "";
  const genreIds = movie.genre_ids || (movie.genres || []).map((genre) => genre.id);
  return withGenreNames({
    id: movie.id,
    title: movie.title || movie.name || "Untitled",
    overview: movie.overview || "No overview has been published for this title yet.",
    posterPath: movie.poster_path || "",
    backdropPath: movie.backdrop_path || "",
    rating: Number(movie.vote_average) || 0,
    voteCount: Number(movie.vote_count) || 0,
    popularity: Number(movie.popularity) || 0,
    releaseDate,
    year: releaseDate.slice(0, 4),
    genreIds,
    runtime: movie.runtime || null,
  });
}

async function tmdb(path, params = {}) {
  const key = configKey();
  if (!key) throw new Error("TMDB is not configured.");
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  url.searchParams.set("api_key", key);
  Object.entries(params).forEach(([name, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(name, value);
    }
  });
  const response = await fetch(url);
  if (!response.ok) {
    const error = new Error("The movie service could not complete that request.");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export async function probeTmdb() {
  if (live) return true;
  if (probed && Date.now() - lastProbeAt < PROBE_RETRY_MS) return false;
  probed = true;
  lastProbeAt = Date.now();
  if (!configKey()) {
    live = false;
    return false;
  }
  try {
    await tmdb("/configuration");
  } catch {
    try {
      await tmdb("/movie/popular", { page: 1 });
    } catch (error) {
      live = false;
      console.warn("TMDB probe failed, using the demo catalogue.", error);
      return false;
    }
  }
  live = true;
  window.dispatchEvent(new Event("mnm:tmdb-live"));
  return true;
}

export function posterUrl(path, size = "w500") {
  if (!path) return "";
  if (String(path).startsWith("http")) return path;
  return `${IMAGE_BASE}/${size}${path}`;
}

export function backdropUrl(path) {
  return posterUrl(path, "w1280");
}

function demoList() {
  return DEMO_MOVIES.map(withGenreNames);
}

function sortMovies(movies, sort) {
  const copy = [...movies];
  if (sort === "rating") {
    copy.sort((a, b) => b.rating - a.rating || b.voteCount - a.voteCount);
  } else if (sort === "newest") {
    copy.sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)));
  } else {
    copy.sort((a, b) => b.popularity - a.popularity || b.rating - a.rating);
  }
  return copy;
}

function paginate(movies, page, pageSize = 12) {
  const start = (page - 1) * pageSize;
  return {
    results: movies.slice(start, start + pageSize),
    page,
    totalPages: Math.max(1, Math.ceil(movies.length / pageSize)),
    totalResults: movies.length,
  };
}

export async function getTrending() {
  if (!(await probeTmdb())) {
    return sortMovies(demoList().filter((movie) => movie.trending), "popularity").slice(0, 10);
  }
  const data = await tmdb("/trending/movie/week");
  return (data.results || []).slice(0, 12).map(mapTmdbMovie);
}

export async function getPopular(page = 1) {
  if (!(await probeTmdb())) {
    return paginate(sortMovies(demoList(), "popularity"), page);
  }
  const data = await tmdb("/movie/popular", { page });
  return {
    results: (data.results || []).map(mapTmdbMovie),
    page: data.page,
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
}

export async function searchMovies(query, page = 1) {
  const clean = query.trim();
  if (!clean) return { results: [], page: 1, totalPages: 1, totalResults: 0 };
  if (!(await probeTmdb())) {
    const matches = demoList().filter((movie) => movie.title.toLowerCase().includes(clean.toLowerCase()));
    return paginate(sortMovies(matches, "popularity"), page);
  }
  const data = await tmdb("/search/movie", { query: clean, page, include_adult: false });
  return {
    results: (data.results || []).map(mapTmdbMovie),
    page: data.page,
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
}

export async function browseMovies({ genre = "", sort = "popularity", page = 1 } = {}) {
  if (!(await probeTmdb())) {
    let movies = demoList();
    if (genre) movies = movies.filter((movie) => movie.genreIds.includes(Number(genre)));
    return paginate(sortMovies(movies, sort), page);
  }
  const sortBy = sort === "rating" ? "vote_average.desc" : sort === "newest" ? "primary_release_date.desc" : "popularity.desc";
  const params = {
    page,
    sort_by: sortBy,
    include_adult: false,
    "vote_count.gte": sort === "rating" ? 200 : 50,
  };
  if (genre) params.with_genres = genre;
  const data = await tmdb("/discover/movie", params);
  return {
    results: (data.results || []).map(mapTmdbMovie),
    page: data.page,
    totalPages: Math.min(data.total_pages || 1, 500),
    totalResults: data.total_results,
  };
}

export async function getMovie(id) {
  const numericId = Number(id);
  if (!(await probeTmdb())) {
    const movie = demoList().find((item) => item.id === numericId);
    if (!movie) {
      const error = new Error("That movie is not in the demo catalogue.");
      error.status = 404;
      throw error;
    }
    const similar = demoList()
      .filter((item) => item.id !== movie.id && item.genreIds.some((genreId) => movie.genreIds.includes(genreId)))
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 8);
    return { ...movie, trailerKey: "", similar };
  }

  const data = await tmdb(`/movie/${numericId}`, { append_to_response: "videos,similar" });
  const videos = data.videos?.results || [];
  const trailer = videos.find((video) => video.site === "YouTube" && video.type === "Trailer" && video.official)
    || videos.find((video) => video.site === "YouTube" && video.type === "Trailer")
    || videos.find((video) => video.site === "YouTube");
  return {
    ...mapTmdbMovie(data),
    trailerKey: trailer?.key || "",
    similar: (data.similar?.results || []).slice(0, 8).map(mapTmdbMovie),
  };
}

export async function getCandidates(params) {
  if (!(await probeTmdb())) {
    let movies = demoList();
    if (params["primary_release_date.gte"]) {
      const min = params["primary_release_date.gte"];
      movies = movies.filter((movie) => movie.releaseDate >= min);
    }
    if (params["primary_release_date.lte"]) {
      const max = params["primary_release_date.lte"];
      movies = movies.filter((movie) => movie.releaseDate && movie.releaseDate <= max);
    }
    if (params["vote_count.lte"]) {
      movies = movies.filter((movie) => movie.voteCount <= Number(params["vote_count.lte"]));
    }
    if (params.with_genres) {
      const ids = String(params.with_genres).split("|").map(Number);
      const requireAll = !String(params.with_genres).includes("|");
      movies = movies.filter((movie) => (
        requireAll
          ? ids.every((id) => movie.genreIds.includes(id))
          : ids.some((id) => movie.genreIds.includes(id))
      ));
    }
    if (params.without_genres) {
      const blocked = String(params.without_genres).split(",").map(Number);
      movies = movies.filter((movie) => !movie.genreIds.some((id) => blocked.includes(id)));
    }
    if (!movies.length) movies = demoList();
    return movies;
  }

  const first = await tmdb("/discover/movie", { ...params, page: 1 });
  let results = first.results || [];
  if ((first.total_pages || 1) > 1) {
    const second = await tmdb("/discover/movie", { ...params, page: 2 });
    results = results.concat(second.results || []);
  }
  if (!results.length) {
    const fallback = await tmdb("/movie/popular", { page: 1 });
    results = fallback.results || [];
  }
  const seen = new Set();
  return results.map(mapTmdbMovie).filter((movie) => {
    if (seen.has(movie.id)) return false;
    seen.add(movie.id);
    return true;
  });
}

export function getDemoCatalogue() {
  return demoList();
}
