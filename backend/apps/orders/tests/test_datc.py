"""Selected DATC movement situations, adapted to test battles without the API."""
from django.test import SimpleTestCase

from apps.games.models import Unit
from apps.maps.models import Province
from apps.orders.models import Order
from apps.orders.services.adjudication import _resolve_convoys


class BattleTests(SimpleTestCase):
    def battle(self, orders, moved="", displaced="", standoff=""):
        # Each line gives power, origin, then destination or supported move.
        rows = [line.split() for line in orders.splitlines() if line.strip()]
        codes = sorted({code for _, *parts in rows for code in parts})
        provinces = {code: Province(id=i, code=code) for i, code in enumerate(codes, 1)}
        units = {src: Unit(id=i, owner_id=int(owner), province=provinces[src])
                 for i, (owner, src, *_) in enumerate(rows, 1)}
        actions = []
        for _, src, *args in rows:
            unit = units[src]
            action = Order(id=unit.id, unit=unit, origin_province=unit.province, order_type="hold")
            if len(args) == 1:
                action.order_type = "move"
                action.target_province = provinces[args[0]]
            elif len(args) == 2:
                action.order_type = "support"
                action.supported_unit = units[args[0]]
                action.supported_origin_province = provinces[args[0]]
                action.support_target_province = provinces[args[1]]
            actions.append(action)

        for batch in (actions, actions[::-1]):
            winners, losses = _resolve_convoys(list(units.values()), batch)
            self.assertEqual({o.origin_province.code for o in winners}, set(moved.split()))
            self.assertEqual({src for src, u in units.items() if u.id in losses}, set(displaced.split()))
            self.assertEqual({o.target_province.code for o in batch if o.result_reason == "standoff"},
                             set(standoff.split()))

    def test_rotation(self):
        self.battle("""1 PAR BUR
                       2 BUR PIC
                       3 PIC PAR""", moved="PAR BUR PIC")

    def test_bounce_breaks_rotation(self):
        self.battle("""1 PAR BUR
                       2 BUR PIC
                       3 PIC PAR
                       4 GAS PAR""", standoff="PAR")

    def test_d12_cannot_support_against_own_holder(self):
        self.battle("""1 TRI
                       1 VIE VEN TRI
                       2 VEN TRI""")

    def test_d13_cannot_support_against_own_bounced_unit(self):
        self.battle("""1 TRI SER
                       1 SER
                       1 VIE VEN TRI
                       2 VEN TRI""")

    def test_d14_extra_foreign_support_suffices(self):
        self.battle("""1 TRI
                       1 VIE VEN TRI
                       2 VEN TRI
                       2 TYR VEN TRI""", moved="VEN", displaced="TRI")

    def test_support_counts_if_own_unit_leaves(self):
        self.battle("""1 TRI SER
                       1 VIE VEN TRI
                       2 VEN TRI
                       3 TYR TRI""", moved="TRI VEN")

    def test_d17_supporter_dislodged_from_supported_destination(self):
        self.battle("""1 CON BLA ANK
                       1 BLA ANK
                       2 ANK CON
                       2 SMY ANK CON
                       2 ARM ANK""", moved="ANK", displaced="CON", standoff="ANK")

    def test_d18_defended_supporter(self):
        self.battle("""1 CON BLA ANK
                       1 BLA ANK
                       1 BUL CON CON
                       2 ANK CON
                       2 SMY ANK CON
                       2 ARM ANK""", moved="BLA", displaced="ANK")

    def test_d19_supporter_saved_by_own_power(self):
        self.battle("""1 CON BLA ANK
                       1 BLA ANK
                       2 ANK CON
                       1 SMY ANK CON""", moved="BLA", displaced="ANK")

    def test_e1_head_to_head_loser_cannot_bounce_replacement(self):
        self.battle("""1 BUR PAR
                       1 PIC BUR PAR
                       2 PAR BUR
                       3 MUN BUR""", moved="BUR MUN", displaced="PAR")

    def test_e3_cannot_help_dislodge_own_opposing_unit(self):
        self.battle("""1 BUR PAR
                       2 PIC BUR PAR
                       2 PAR BUR""")

    def test_e4_undislodged_opponent_still_blocks(self):
        self.battle("""1 BUR PAR
                       1 PIC BUR PAR
                       2 PAR BUR
                       3 MUN BUR
                       4 GAS PAR
                       4 BRE GAS PAR""", standoff="BUR PAR")

    def test_e5_dislodged_by_third_party_still_blocks(self):
        self.battle("""1 BUR PAR
                       2 PAR BUR
                       3 MUN BUR
                       4 GAS PAR
                       4 BRE GAS PAR""", moved="GAS", displaced="PAR", standoff="BUR")

    def test_e7_to_e9_defender_support_cannot_break_tie_unless_vacated(self):
        for destination, winners in (("", ""), ("NWY", ""), ("NWG", "NTH NWY")):
            with self.subTest(destination=destination):
                self.battle(f"""1 NTH {destination}
                                1 YOR NWY NTH
                                2 HOL HEL NTH
                                2 HEL NTH
                                3 SKA NWY NTH
                                3 NWY NTH""", moved=winners)

    def test_d20_friendly_attack_does_not_cut_support(self):
        self.battle("""1 PAR BUR
                       1 PIC PAR BUR
                       1 BEL PIC
                       2 BUR""", moved="PAR", displaced="BUR")

    def test_d21_dislodged_attacker_still_cuts_support_elsewhere(self):
        self.battle("""1 PAR BUR
                       1 PIC PAR BUR
                       2 BUR
                       2 BEL PIC
                       3 HOL BEL
                       3 RUH HOL BEL""", moved="HOL", displaced="BEL")

    def test_d10_direct_self_dislodgement(self):
        self.battle("""1 PAR BUR
                       1 BUR
                       2 PIC PAR BUR""")

    def test_d11_own_unit_returns_after_bounce(self):
        self.battle("""1 PAR BUR
                       1 BUR MUN
                       2 MUN
                       2 PIC PAR BUR""")

    def test_d15_attack_from_supported_target_does_not_cut(self):
        self.battle("""1 PAR BUR
                       1 PIC PAR BUR
                       2 BUR PIC""", moved="PAR", displaced="BUR")

    def test_e2_friendly_head_to_head(self):
        self.battle("""1 PAR BUR
                       1 BUR PAR
                       2 PIC PAR BUR""")

    def test_large_batch(self):
        for _ in range(1000):
            self.battle("""1 PAR BUR
                           2 BUR PIC
                           3 PIC PAR""", moved="PAR BUR PIC")
