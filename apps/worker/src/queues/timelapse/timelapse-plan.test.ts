import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildFfmpegArgs,
  buildTimelapsePlan,
  renderConcatFile,
  type TimelapseFrame,
} from "./timelapse-plan";

function frame(id: string, capturedAt: string, objectKey = `images/${id}.jpg`): TimelapseFrame {
  return { id, capturedAt, objectKey };
}

describe("buildTimelapsePlan", () => {
  it("ordonne les images et calcule la durée à la cadence choisie", () => {
    const plan = buildTimelapsePlan(
      [
        frame("3", "2026-12-06T10:00:06.000Z"),
        frame("1", "2026-12-06T10:00:00.000Z"),
        frame("2", "2026-12-06T10:00:03.000Z"),
        frame("4", "2026-12-06T10:00:09.000Z"),
        frame("5", "2026-12-06T10:00:12.000Z"),
      ],
      5,
      3,
    );

    assert.deepEqual(
      plan.frames.map((item) => item.id),
      ["1", "2", "3", "4", "5"],
    );
    assert.equal(plan.frameCount, 5);
    assert.equal(plan.durationSeconds, 1);
    assert.deepEqual(plan.missingRanges, []);
    assert.deepEqual(plan.warnings, []);
  });

  it("détecte une plage manquante et marque la vidéo comme partielle", () => {
    const plan = buildTimelapsePlan(
      [
        frame("1", "2026-12-06T10:00:00.000Z"),
        frame("2", "2026-12-06T10:00:03.000Z"),
        frame("3", "2026-12-06T10:00:33.000Z"),
      ],
      15,
      3,
    );

    assert.deepEqual(plan.missingRanges, [
      {
        from: "2026-12-06T10:00:03.000Z",
        to: "2026-12-06T10:00:33.000Z",
      },
    ]);
    assert.deepEqual(plan.warnings, ["MISSING_IMAGES"]);
  });

  it("signale une demande sans image et déduplique les frames", () => {
    const duplicate = frame("1", "2026-12-06T10:00:00.000Z");
    const plan = buildTimelapsePlan([duplicate, duplicate], 15, 3);

    assert.equal(plan.frameCount, 1);
    assert.equal(buildTimelapsePlan([], 15, 3).warnings[0], "NO_IMAGES");
  });
});

describe("renderConcatFile", () => {
  it("écrit une durée par image et échappe les apostrophes", () => {
    const content = renderConcatFile(
      [frame("1", "2026-12-06T10:00:00.000Z", "images/l'image.jpg")],
      10,
    );

    assert.match(content, /file 'images\/l'\\''image\.jpg'/);
    assert.match(content, /duration 0\.100000/);
  });
});

describe("buildFfmpegArgs", () => {
  it("configure un MP4 compatible avec la cadence et le faststart", () => {
    const args = buildFfmpegArgs("frames.txt", "output.mp4", 25);

    assert.ok(args.includes("concat"));
    assert.equal(args.at(-1), "output.mp4");
    assert.equal(args[args.indexOf("-r") + 1], "25");
    assert.equal(args[args.indexOf("-vf") + 1], "scale=in_range=full:out_range=limited");
    assert.equal(args[args.indexOf("-pix_fmt") + 1], "yuv420p");
    assert.ok(args.includes("+faststart"));
  });
});
