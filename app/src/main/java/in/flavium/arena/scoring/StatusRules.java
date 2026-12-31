package in.flavium.arena.scoring;

import in.flavium.arena.model.Match;

/**
 * Which status may follow which, for fixtures and for heats and finals. Pure Java,
 * covered by unit tests.
 *
 *   Upcoming   to Live or Postponed
 *   Live       to Paused, Completed or Postponed; back to Upcoming while nothing is scored
 *   Paused     to Live, Completed or Postponed
 *   Postponed  to Live; to Upcoming while nothing is scored
 *   Completed  to Live, when it was completed by mistake
 */
public final class StatusRules {

    private StatusRules() {
    }

    /** Why the status cannot change like this, in words, or null when it can. */
    public static String problemWith(String from, String to, boolean hasScore) {
        if (to.equals(from)) {
            return null;
        }
        if (Match.STATUS_UPCOMING.equals(to)) {
            if (hasScore) {
                return "This already has a score, so it cannot go back to Upcoming.";
            }
            return Match.STATUS_LIVE.equals(from) || Match.STATUS_POSTPONED.equals(from)
                    ? null : notPossible(from, to);
        }
        if (Match.STATUS_LIVE.equals(to)) {
            return null;
        }
        if (Match.STATUS_UPCOMING.equals(from)) {
            return Match.STATUS_POSTPONED.equals(to) ? null
                    : "This has not started yet. Set it to Live first.";
        }
        if (Match.STATUS_LIVE.equals(from) || Match.STATUS_PAUSED.equals(from)) {
            return null;
        }
        return notPossible(from, to);
    }

    private static String notPossible(String from, String to) {
        return "The status cannot go from " + label(from) + " to " + label(to)
                + ". Set it to Live first.";
    }

    private static String label(String status) {
        for (int i = 0; i < Match.STATUSES.length; i++) {
            if (Match.STATUSES[i].equals(status)) {
                return Match.STATUS_LABELS[i];
            }
        }
        return status;
    }
}
