"""Exact minimum-rank assignment for at most seven players and seven countries."""
from itertools import permutations
from secrets import choice

from rest_framework.exceptions import ValidationError

from apps.games.models import GamePlayer


def valid_preferences(preferences):
    countries = {code for code, _ in GamePlayer.COUNTRY_CHOICES}
    return (isinstance(preferences, list) and len(preferences) == len(countries)
            and all(isinstance(code, str) for code in preferences)
            and set(preferences) == countries)


def assign_drafted_countries(players):
    if not all(valid_preferences(player.country_preferences) for player in players):
        raise ValidationError({"detail": "Před spuštěním musí všichni hráči uložit preference národů."})
    ranks = [{code: rank for rank, code in enumerate(player.country_preferences)} for player in players]
    countries = [code for code, _ in GamePlayer.COUNTRY_CHOICES]
    best_score = None
    best = []
    # 7! = 5040 assignments at most. No player receives the same country twice.
    for assignment in permutations(countries, len(players)):
        score = sum(ranks[index][code] for index, code in enumerate(assignment))
        if best_score is None or score < best_score:
            best_score, best = score, [assignment]
        elif score == best_score:
            best.append(assignment)
    return choice(best)
