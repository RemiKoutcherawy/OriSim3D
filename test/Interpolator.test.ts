import { Interpolator } from "../js/Interpolator.js";
import { describe, it } from "node:test";
import { assertEquals } from "@std/assert";

/**
 * Helper to test interpolators with expected values at t=0, t=0.5, t=1
 * Eliminates duplicated code warnings
 */
function testInterpolator(
    name: string,
    interpolator: (t: number) => number,
    expected: { t0: number; t05: number; t1: number }
) {
    it(name, () => {
        const i = interpolator;
        const t0 = i(0);
        const t1 = i(1);
        const t05 = i(0.5);
        assertEquals(Math.round(t0 * 10), expected.t0);
        assertEquals(Math.round(t05 * 10), expected.t05);
        assertEquals(Math.round(t1 * 10), expected.t1);
    });
}

describe("Interpolator", () => {
    // Standard interpolators (t0=0, t05=5, t1=10)
    testInterpolator("LinearInterpolator", Interpolator.LinearInterpolator, { t0: 0, t05: 5, t1: 10 });
    testInterpolator("AccelerateDecelerateInterpolator", Interpolator.AccelerateDecelerateInterpolator, { t0: 0, t05: 5, t1: 10 });

    // Spring variants (t05=9)
    testInterpolator("SpringOvershootInterpolator", Interpolator.SpringOvershootInterpolator, { t0: 0, t05: 9, t1: 10 });
    testInterpolator("SpringBounceInterpolator", Interpolator.SpringBounceInterpolator, { t0: 0, t05: 9, t1: 10 });

    // Special cases
    testInterpolator("GravityBounceInterpolator", Interpolator.GravityBounceInterpolator, { t0: 0, t05: 10, t1: 10 });
    testInterpolator("BounceInterpolator", Interpolator.BounceInterpolator, { t0: 0, t05: 7, t1: 10 });
    testInterpolator("OvershootInterpolator", Interpolator.OvershootInterpolator, { t0: 0, t05: 11, t1: 10 });
    testInterpolator("AnticipateInterpolator", Interpolator.AnticipateInterpolator, { t0: 0, t05: -1, t1: 10 });
    testInterpolator("AnticipateOvershootInterpolator", Interpolator.AnticipateOvershootInterpolator, { t0: 0, t05: 5, t1: 10 });
});
