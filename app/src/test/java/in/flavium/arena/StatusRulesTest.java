package in.flavium.arena;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import in.flavium.arena.model.Match;
import in.flavium.arena.scoring.StatusRules;

import org.junit.Test;

/** Which status may follow which, for every pair. */
public class StatusRulesTest {

    @Test
    public void everyStepIsAllowedOrRefusedAsDescribed() {
        // Rows: from. Columns: to Upcoming, Live, Paused, Completed, Postponed.
        String[] before = {"yynny", "yyyyy", "nyyyy", "nynyn", "yynny"};
        String[] scored = {"yynny", "nyyyy", "nyyyy", "nynyn", "nynny"};
        for (int from = 0; from < Match.STATUSES.length; from++) {
            for (int to = 0; to < Match.STATUSES.length; to++) {
                check(from, to, false, before[from].charAt(to) == 'y');
                check(from, to, true, scored[from].charAt(to) == 'y');
            }
        }
        assertEquals("This has not started yet. Set it to Live first.",
                StatusRules.problemWith(Match.STATUS_UPCOMING, Match.STATUS_COMPLETED, false));
    }

    private static void check(int from, int to, boolean hasScore, boolean allowed) {
        String name = Match.STATUSES[from] + " to " + Match.STATUSES[to] + ", score " + hasScore;
        String problem = StatusRules.problemWith(Match.STATUSES[from], Match.STATUSES[to],
                hasScore);
        if (allowed) {
            assertNull(name, problem);
        } else {
            assertNotNull(name, problem);
        }
    }
}
