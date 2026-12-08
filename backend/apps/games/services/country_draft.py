"""Exact minimum-rank assignment for at most seven players and seven countries."""
from django.utils.translation import gettext
from itertools import permutations
from secrets import choice
from secrets import randbelow
from functools import lru_cache

from rest_framework.exceptions import ValidationError

from apps.games.models import GamePlayer


def valid_preferences(preferences, game=None):
    countries = {code for code, _ in (game.map_definition.countries if game else GamePlayer.COUNTRY_CHOICES)}
    return (isinstance(preferences, list) and len(preferences) == len(countries)
            and all(isinstance(code, str) for code in preferences)
            and set(preferences) == countries)


def assign_drafted_countries(players):
    game = getattr(players[0], "game", None)
    if not all(valid_preferences(player.country_preferences, game) for player in players):
        raise ValidationError({"detail": gettext("Před spuštěním musí všichni hráči uložit preference národů.")})
    ranks = [{code: rank for rank, code in enumerate(player.country_preferences)} for player in players]
    countries = [code for code, _ in (game.map_definition.countries if game else GamePlayer.COUNTRY_CHOICES)]
    if len(countries) > 7:
        # Bitmask dynamic programming keeps a 15-country draft below 2^15 states.
        @lru_cache(maxsize=None)
        def optimum(mask):
            index = mask.bit_count()
            if index == len(players):
                return 0, 1
            best, ways = None, 0
            for position, code in enumerate(countries):
                if mask & (1 << position):
                    continue
                remaining, count = optimum(mask | (1 << position))
                score = ranks[index][code] + remaining
                if best is None or score < best:
                    best, ways = score, count
                elif score == best:
                    ways += count
            return best, ways
        assigned, mask = [], 0
        for index in range(len(players)):
            score, ways = optimum(mask)
            draw = randbelow(ways)
            for position, code in enumerate(countries):
                if mask & (1 << position):
                    continue
                remaining, count = optimum(mask | (1 << position))
                if ranks[index][code] + remaining != score:
                    continue
                if draw < count:
                    assigned.append(code)
                    mask |= 1 << position
                    break
                draw -= count
        return tuple(assigned)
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
