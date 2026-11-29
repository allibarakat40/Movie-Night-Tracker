import {
  findMood,
  findOccasion,
  genreName,
} from "./catalog.js";

const CURRENT_YEAR = new Date().getFullYear();

function overlap(ids, targets) {
  return (ids || []).filter((id) => targets.includes(Number(id)));
}

function ratingPoints(rating) {
  return Math.round(((Number(rating) || 0) / 10) * 18);
}

function popularityPoints(popularity) {
  return Math.min(12, Math.round(Math.log10((Number(popularity) || 0) + 1) * 4));
}

/*
  Score one film against a viewer's choices.
  Points are intentional and explained so the result is not a random pick.
*/
export function scoreMovie(movie, prefs) {
  const genres = movie.genreIds || [];
  const year = Number(movie.year) || 0;
  const rating = Number(movie.rating) || 0;
  const votes = Number(movie.voteCount) || 0;
  const popularity = Number(movie.popularity) || 0;
  let score = 0;
  const reasons = [];

  const mood = findMood(prefs.mood);
  if (mood) {
    const matched = overlap(genres, mood.genres);
    if (matched.length) {
      score += 28;
      reasons.push({
        label: "Mood",
        points: 28,
        text: `Fits a ${mood.label.toLowerCase()} mood through ${matched.map(genreName).join(" and ")}.`,
      });
    }
  }

  if (prefs.genre && prefs.genre !== "any") {
    const genreId = Number(prefs.genre);
    if (genres.includes(genreId)) {
      score += 26;
      reasons.push({
        label: "Genre",
        points: 26,
        text: `Includes your chosen genre, ${genreName(genreId)}.`,
      });
    } else {
      score -= 15;
    }
  }

  const ratePts = ratingPoints(rating);
  score += ratePts;
  if (rating >= 7) {
    reasons.push({
      label: "Rating",
      points: ratePts,
      text: `Rated ${rating.toFixed(1)} from ${votes.toLocaleString()} votes.`,
    });
  }

  const popPts = popularityPoints(popularity);
  score += popPts;
  if (popPts >= 8) {
    reasons.push({
      label: "Popularity",
      points: popPts,
      text: "Widely watched, so it is an easy film to suggest.",
    });
  }

  if (prefs.preference === "recent") {
    if (year >= CURRENT_YEAR - 2) {
      score += 16;
      reasons.push({
        label: "Preference",
        points: 16,
        text: `Released in ${year}, which counts as recent.`,
      });
    } else {
      score -= 10;
    }
  }

  if (prefs.preference === "classic") {
    if (year && year <= 2005) {
      score += 16;
      reasons.push({
        label: "Preference",
        points: 16,
        text: `${year} puts it in the classic range for this match.`,
      });
    } else {
      score -= 8;
    }
  }

  if (prefs.preference === "rated" && rating >= 7.6 && votes >= 200) {
    score += 16;
    reasons.push({
      label: "Preference",
      points: 16,
      text: "Clears the highly rated bar on both score and number of votes.",
    });
  }

  if (prefs.preference === "popular" && (popularity >= 40 || votes >= 1500)) {
    score += 16;
    reasons.push({
      label: "Preference",
      points: 16,
      text: "Matches a popular-movie preference.",
    });
  }

  if (prefs.preference === "gems") {
    const gem = rating >= 7.2 && votes >= 80 && votes <= 2500 && popularity < 80;
    if (gem) {
      score += 18;
      reasons.push({
        label: "Preference",
        points: 18,
        text: "Strong rating without blockbuster-level attention, so it plays as a hidden gem.",
      });
    } else if (votes > 8000) {
      score -= 8;
    }
  }

  const occasion = findOccasion(prefs.occasion);
  if (occasion) {
    const suited = overlap(genres, occasion.boost);
    const blocked = overlap(genres, occasion.avoid);
    if (suited.length && !blocked.length) {
      score += 12;
      reasons.push({
        label: "Occasion",
        points: 12,
        text: `Suits a ${occasion.label.toLowerCase()}.`,
      });
    } else if (blocked.length) {
      score -= 22;
      reasons.push({
        label: "Occasion",
        points: -22,
        text: `A weaker fit for a ${occasion.label.toLowerCase()} because of its ${blocked.map(genreName).join(" / ").toLowerCase()} tone.`,
      });
    }
  }

  return {
    movie,
    score: Math.max(0, Math.round(score)),
    reasons,
  };
}

export function rankMovies(movies, prefs, limit = 8) {
  const ranked = movies
    .map((movie) => scoreMovie(movie, prefs))
    .sort((a, b) => b.score - a.score || (b.movie.rating || 0) - (a.movie.rating || 0));

  const strong = ranked.filter((row) => row.score >= 36 && row.reasons.some((reason) => reason.points > 0));
  const chosen = (strong.length >= 4 ? strong : ranked.filter((row) => row.score >= 24)).slice(0, limit);
  return chosen.length ? chosen : ranked.slice(0, Math.min(4, ranked.length));
}

export function buildDiscoverParams(prefs) {
  const params = {
    include_adult: false,
    "vote_count.gte": 80,
    sort_by: "popularity.desc",
  };
  const mood = findMood(prefs.mood);

  if (prefs.genre && prefs.genre !== "any") {
    params.with_genres = String(prefs.genre);
  } else if (mood) {
    params.with_genres = mood.genres.join("|");
  }

  if (prefs.preference === "recent") {
    params["primary_release_date.gte"] = `${CURRENT_YEAR - 2}-01-01`;
    params.sort_by = "popularity.desc";
    params["vote_count.gte"] = 40;
  }

  if (prefs.preference === "classic") {
    params["primary_release_date.lte"] = "2005-12-31";
    params.sort_by = "vote_average.desc";
    params["vote_count.gte"] = 200;
  }

  if (prefs.preference === "rated") {
    params.sort_by = "vote_average.desc";
    params["vote_count.gte"] = 400;
  }

  if (prefs.preference === "gems") {
    params.sort_by = "vote_average.desc";
    params["vote_count.gte"] = 80;
    params["vote_count.lte"] = 2500;
  }

  const occasion = findOccasion(prefs.occasion);
  if (occasion?.avoid.length && prefs.occasion !== "friends") {
    params.without_genres = occasion.avoid.join(",");
  }

  return params;
}

export function summarizeGroup(participants) {
  const counts = {};
  participants.forEach((person) => {
    if (person.genre && person.genre !== "any") {
      const id = Number(person.genre);
      counts[id] = (counts[id] || 0) + 1;
    }
    const mood = findMood(person.mood);
    mood?.genres.forEach((id) => {
      counts[id] = (counts[id] || 0) + 0.5;
    });
  });

  const ranked = Object.entries(counts)
    .map(([id, weight]) => ({ id: Number(id), name: genreName(id), weight }))
    .sort((a, b) => b.weight - a.weight);

  const threshold = participants.length > 1 ? 1 : 0.5;
  return ranked.filter((entry) => entry.weight >= threshold).slice(0, 4);
}

export function rankForGroup(movies, participants) {
  const shared = summarizeGroup(participants);
  const sharedIds = new Set(shared.filter((entry) => entry.weight >= 1).map((entry) => entry.id));

  return movies
    .map((movie) => {
      const individual = participants.map((person) => ({
        name: person.name,
        ...scoreMovie(movie, person),
      }));
      const average = individual.reduce((sum, row) => sum + row.score, 0) / individual.length;
      const matchedShared = (movie.genreIds || []).filter((id) => sharedIds.has(Number(id)));
      const bonus = matchedShared.length ? 10 : 0;
      const reasons = [];

      if (matchedShared.length) {
        reasons.push({
          label: "Group",
          points: bonus,
          text: `Shares the group's overlapping taste: ${matchedShared.map(genreName).join(", ")}.`,
        });
      }

      const supporters = individual.filter((row) => row.score >= 40);
      if (supporters.length) {
        reasons.push({
          label: "People",
          points: 0,
          text: `Works especially well for ${supporters.map((row) => row.name).join(", ")}.`,
        });
      }

      individual
        .filter((row) => row.score >= 36)
        .slice(0, 3)
        .forEach((row) => {
          const lead = row.reasons.find((reason) => reason.points > 0);
          if (lead) {
            reasons.push({
              label: row.name,
              points: row.score,
              text: lead.text,
            });
          }
        });

      if (!reasons.length) {
        reasons.push({
          label: "Group",
          points: 0,
          text: "Closest available title for this mix of tastes.",
        });
      }

      return {
        movie,
        score: Math.round(average + bonus),
        reasons,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}
