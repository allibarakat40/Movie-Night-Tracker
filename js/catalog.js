export const GENRES = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 99, name: "Documentary" },
  { id: 18, name: "Drama" },
  { id: 27, name: "Horror" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Sci-Fi" },
  { id: 53, name: "Thriller" },
];

const EXTRA_GENRES = {
  14: "Fantasy",
  36: "History",
  80: "Crime",
  9648: "Mystery",
  10402: "Music",
  10751: "Family",
  10752: "War",
};

const GENRE_LOOKUP = Object.fromEntries([
  ...GENRES.map((genre) => [genre.id, genre.name]),
  ...Object.entries(EXTRA_GENRES).map(([id, name]) => [Number(id), name]),
]);

export const MOODS = [
  { id: "happy", label: "Happy", genres: [35, 16, 10751] },
  { id: "relaxed", label: "Relaxed", genres: [18, 99, 16] },
  { id: "romantic", label: "Romantic", genres: [10749, 18] },
  { id: "excited", label: "Excited", genres: [28, 12, 878] },
  { id: "emotional", label: "Emotional", genres: [18, 10749] },
  { id: "adventurous", label: "Adventurous", genres: [12, 28, 14] },
  { id: "suspenseful", label: "Suspenseful", genres: [53, 27, 9648] },
];

export const PREFERENCES = [
  { id: "recent", label: "Recently released" },
  { id: "classic", label: "Classic movies" },
  { id: "rated", label: "Highly rated" },
  { id: "popular", label: "Popular movies" },
  { id: "gems", label: "Hidden gems" },
];

export const OCCASIONS = [
  { id: "solo", label: "Solo movie night", boost: [18, 878, 53], avoid: [] },
  { id: "date", label: "Date night", boost: [10749, 35, 18], avoid: [27] },
  { id: "family", label: "Family movie night", boost: [16, 12, 10751], avoid: [27, 53, 80] },
  { id: "friends", label: "Friends' movie night", boost: [35, 28, 12, 27], avoid: [] },
];

export function genreName(id) {
  return GENRE_LOOKUP[Number(id)] || "Film";
}

export function genreNames(ids = []) {
  const names = ids.map((id) => genreName(id)).filter((name) => name !== "Film");
  return names.length ? names : ["Film"];
}

export function findMood(id) {
  return MOODS.find((mood) => mood.id === id) || null;
}

export function findOccasion(id) {
  return OCCASIONS.find((occasion) => occasion.id === id) || null;
}

export function findPreference(id) {
  return PREFERENCES.find((preference) => preference.id === id) || null;
}
