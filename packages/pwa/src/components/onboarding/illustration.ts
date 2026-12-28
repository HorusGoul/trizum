import cast from "./cast.svg?raw";

const clamp = (x: number) => Math.max(0, Math.min(x, 1));
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

function repeat(n: number, f: (index: number) => string) {
  return Array.from({ length: n }, (_, i) => f(i)).join("");
}

function materials() {
  const key = "env-",
    used = new Map<string, string>();

  const palettes = new Map(
    Object.entries({
      "#ff5137": "#ff9361 #f32d55",
      "#ffcf35": "#fff289 #ff9a19",
      "#fff5d5": "#fffefa #ffdfb4",
      "#182649": "#414679 #17143e",
      "#225ecc": "#6dcaff #353dde",
      "#0e8066": "#49e3b2 #046883",
      "#9cdbff": "#e5e0ff #57c8ff",
      "#ffc0b1": "#fff4d8 #ff9380",
      "#ffce50": "#fff4c4 #ff9766",
      "#ffcd8b": "#e6deff #e48bfc",
      "#9cdafa": "#e2ddff #67c8fe",
      "#92e0d9": "#d5faff #43b2ef",
      "#bbacff": "#c6acff #4b3baf",
      "#f9b985": "#ffdba2 #ff9179",
    }),
  );

  function fill(c: string) {
    if (!c || !c.startsWith("#") || c.length !== 7) return c;

    if (!used.has(c)) used.set(c, key + used.size);

    return "url(#" + used.get(c) + ")";
  }

  function tone(c: string, d: number) {
    return (
      "#" +
      (c.slice(1).match(/../g) ?? [])
        .map((v, j) => {
          let n = parseInt(v, 16);

          return Math.round(
            d > 0 ? n + (255 - n) * d : Math.min(255, n * (1 + d) + (j === 2 ? 18 : 0)),
          )
            .toString(16)
            .padStart(2, "0");
        })
        .join("")
    );
  }

  function finish(s: string) {
    let defs = "";

    for (let [c, id] of used) {
      let [x, y] = (palettes.get(c) || tone(c, 0.2) + " " + tone(c, -0.1)).split(" ");
      defs +=
        '<linearGradient id="' +
        id +
        '" x1="20%" y1="0%" x2="65%" y2="100%"><stop stop-color="' +
        x +
        '"/><stop offset="1" stop-color="' +
        y +
        '"/></linearGradient>';
    }

    return s + "<defs>" + defs + "</defs>";
  }

  return { fill, finish };
}

const navy = "#182649",
  red = "#ff5137",
  lemon = "#ffcf35",
  cream = "#fff5d5",
  blue = "#225ecc",
  green = "#0e8066",
  pink = "#ff91a2",
  ink = "#30213e",
  colors7 = [red, blue, lemon, green, pink, "#9672ef"];

// Key poses for the five beats in each story. The first interval moves
// from the establishing shot to the action and the second to settlement.
const scenes = {
  trip: { sky: "#9cdbff", poses: [0, 0.43, 1, 1.56, 2] },
  group: { sky: "#92e0d9", poses: [0, 0.15, 1, 1.58, 2] },
  home: { sky: "#f9b985", poses: [0, 0.5, 1, 1.5, 2] },
  couple: { sky: "#b0d8ff", poses: [0, 0.28, 1, 1.72, 2] },
  dinner: { sky: "#ffc0b1", poses: [0, 0.48, 1, 1.55, 2] },
  event: { sky: "#bbacff", poses: [0, 0.55, 1, 1.62, 2] },
};

export type Scene = keyof typeof scenes;

// Every beat draws the same cast in the same order. Collect its transforms
// once so the browser can scrub a single vector scene without swapping images.
type Pose = { x: number; y: number; scale: number; rotation: number };

function axis(values: number[], unit = "") {
  let result = String(values[0]) + unit;

  for (let i = 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    if (change) result += " + " + change + unit + " * var(--beat" + i + ")";
  }

  return "calc(" + result + ")";
}

export function illustration(scene: Scene, compact: boolean, labels: Record<string, string>) {
  const frames: Pose[][] = [];
  let svg = "";

  for (let pos = 0; pos < 5; pos++) {
    const frame: Pose[] = [];
    frames.push(frame);
    svg = draw(scene, pos, compact, labels, frame);
  }

  return svg.replace(/data-pose="(\d+)"/g, (_, id: string) => {
    const poses = frames.map((frame) => frame[Number(id)]);
    const first = poses[0];

    if (
      poses.every(
        (p) =>
          p.x === first.x &&
          p.y === first.y &&
          p.scale === first.scale &&
          p.rotation === first.rotation,
      )
    ) {
      return (
        'transform="translate(' +
        first.x +
        " " +
        first.y +
        ") rotate(" +
        first.rotation +
        ") scale(" +
        first.scale +
        ')"'
      );
    }

    const value = (key: keyof Pose, unit = "") =>
      axis(
        poses.map((p) => p[key]),
        unit,
      );

    return (
      'style="transform:translate(' +
      value("x", "px") +
      "," +
      value("y", "px") +
      ") rotate(" +
      value("rotation", "deg") +
      ") scale(" +
      value("scale") +
      ')"'
    );
  });
}

function draw(
  scene: Scene,
  pos: number,
  compact: boolean,
  labels: Record<string, string>,
  frame: Pose[],
) {
  const { sky, poses } = scenes[scene];
  const v = poses[pos];
  const { fill, finish } = materials();

  const a = clamp(v),
    b = clamp(v - 1),
    rect = (x: number, y: number, W: number, H: number, c: string, r = 0) =>
      '<rect x="' +
      x +
      '" y="' +
      y +
      '" width="' +
      W +
      '" height="' +
      H +
      '" fill="' +
      fill(c) +
      '" rx="' +
      r +
      '"/>',
    ellipse = (x: number, y: number, r: number, c: string, h = r) =>
      '<ellipse cx="' +
      x +
      '" cy="' +
      y +
      '" rx="' +
      r +
      '" ry="' +
      h +
      '" fill="' +
      fill(c) +
      '"/>',
    path = (d: string, c: string) => '<path d="M' + d + '" fill="' + fill(c) + '"/>',
    stroke = (d: string, c: string, k: number) =>
      '<path d="M' +
      d +
      '" fill="none" stroke="' +
      c +
      '" stroke-width="' +
      k +
      '" stroke-linecap="round" stroke-linejoin="round"/>',
    group = (x: number, y: number, scale: number, body: string, rotation = 0) => {
      const id = frame.push({ x, y, scale, rotation }) - 1;

      return '<g data-pose="' + id + '">' + body + "</g>";
    },
    copies = repeat,
    star = (x: number, y: number, z: number, c = cream) =>
      group(x, y, z, path("0 -16Q1 0 12 0Q0 1 0 16Q-1 0 -12 0Q0 -1 0 -16", c)),
    face = (j: number, z = 1) =>
      group(
        -40.5 * z,
        -34.83 * z,
        0.81 * z,
        '<g transform="translate(50 50) scale(1 ' +
          (compact ? 1.22 : 1) +
          ') translate(-50 -50)"><g class="blob" style="--delay:-' +
          j * 831 +
          'ms"><use href="#avatar' +
          (j % 12) +
          '"/></g></g>',
      ),
    sun = (x: number, y: number) =>
      ellipse(x, y, 53, "#fff6a1") +
      path(
        "-25 157q16-14 40-11q27-35 45 0q25-4 38 11M286 223q21-15 33-10q19-31 45 0q25-3 38 10",
        cream,
      ),
    mount = group(
      -v * 33,
      0,
      1,
      copies(16, (j) =>
        group(
          40 + 143 * (j - 6),
          166 + 27 * (j % 2),
          1,
          path("-135 197Q-43 2-3 0Q41-7 138 197Z", j % 2 ? "#586bc6" : "#708fe0") +
            path("-69 81Q-22 0-3 0Q20-5 63 67Q34 52 15 71T-18 68Q-29 53-69 81", cream),
        ),
      ),
    ),
    tree = (x: number, y: number, z: number) =>
      group(
        x,
        y,
        z,
        rect(-4, -34, 8, 36, ink, 4) +
          path("-31-22Q-27-48-15-76Q-2-112 14-79Q29-42 31-23Q35-7 0-7Q-34-7-31-22", "#118b8a") +
          path("-24-47Q-9-112 6-91Q16-80 22-53Q4-63-4-52Q-16-41-24-47", cream),
      ),
    plant = (x: number, y: number, z: number) =>
      group(
        x,
        y,
        z,
        path("0 0Q-59-10-47-51Q-11-46 0 0Q-19-60 12-84Q32-37 0 0Q14-54 51-43Q48-9 0 0", green) +
          path("-30-7H30L21 34H-21Z", "#ed6441") +
          rect(-32, -12, 64, 10, cream, 3),
      ),
    table = (c: string) =>
      path("-780 352Q-304 420-20 343Q185 293 417 345Q679 415 1170 347V475H-780Z", c) +
      path("-780 366Q-304 434-20 355Q185 308 417 355Q679 426 1170 357V475H-780Z", "#fff4ba42") +
      ellipse(195, 422, 132, "#83244c44", 39);

  const wheel = (x: number, y: number, r: number) =>
    ellipse(x, y, r, navy) + ellipse(x, y, r - 6, cream) + ellipse(x, y, 5, navy);

  let s = "";

  if (scene === "home") {
    s +=
      rect(-780, 279, 1950, 191, "#e47857") +
      plant(-84, 343, 1.35) +
      plant(461, 357, 1.56) +
      plant(544, 323, 0.7) +
      rect(50, 144, 290, 159, "#e78a72", 63) +
      rect(54, 151, 284, 150, cream, 59) +
      rect(63, 161, 266, 128, "#4850a3", 53) +
      ellipse(254, 207, 36, lemon) +
      copies(14, (j) => star(74 + j * 16, 177 + ((j * 27) % 94), 0.33));
    s +=
      plant(42, 330, 0.85) +
      ellipse(195, 424, 181, "#61356266", 26) +
      copies(3, (j) => rect(28 + j * 110, 293, 115, 127, "#077364", 45)) +
      copies(3, (j) => group(99 + j * 96, 312 + 199 * (1 - a), 1, face(j, 1.52))) +
      rect(33, 371, 325, 57, "#189d83", 27) +
      rect(9, 332, 58, 98, "#077364", 21) +
      rect(326, 332, 56, 98, "#077364", 21);
    s += group(
      194,
      356 + 340 * ease(v * 2),
      1,
      plant(31, -31, 1.2) +
        ellipse(-24, -62, 32, red) +
        rect(-68, -54, 136, 135, "#ffb847", 8) +
        ellipse(0, 10, 33, cream) +
        path("0 34Q-54-9-24-11Q-9-11 0 2Q18-27 31-4Q42 8 0 34", red),
    );
    let k = ease(v * 2) - ease((v - 0.52) * 2);
    s += group(
      197,
      292,
      k,
      rect(-132, -66, 264, 103, cream, 25) +
        path("84 26l34 26-4-31", cream) +
        '<text x="-109" y="-25" fill="#212345" font-size="21" font-weight="680">' +
        labels["Hey, could you…"].replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
        "</text>" +
        stroke("-106 5h121", navy, 3) +
        stroke("92-2l18 18m0-18-18 18", red, 4),
    );
    s += copies(3, (j) =>
      group(
        98 + j * 96,
        392,
        ease(b * 2) * (j ? 1 : 1 - ease((b - 0.5) * 2)),
        rect(-34, -14, 68, 33, cream, 18) +
          '<text text-anchor="middle" y="8" fill="#182649" font-size="17" font-weight="750">' +
          labels["€16"].replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
          "</text>",
      ),
    );
  }

  if (scene === "trip") {
    s +=
      sun(310 - 53 * v, 195 + 21 * v) +
      mount +
      path(
        "-780 308Q-431 274-183 339T0 356Q176 267 390 324Q617 390 849 306T1170 323V470H-780Z",
        "#e7fbff",
      ) +
      copies(33, (j) =>
        tree((j - 12) * 65 - 60 - v * 55, 375 + 35 * Math.sin(j - 12), 0.7 + (j % 3) * 0.38),
      ) +
      path("-780 398Q-273 489 0 430L390 350Q620 308 1170 402V470H-780Z", "#b4d9fd");
    s += stroke("-780 472L1170-82", navy, 4);
    s += group(
      153 + 51 * v,
      206 - 14.5 * v,
      1,
      stroke("0 0V43", navy, 7) +
        rect(-15, -5, 30, 10, navy, 4) +
        rect(-108, 37, 216, 131, red, 33) +
        rect(-101, 49, 202, 79, navy, 23) +
        rect(-93, 56, 186, 66, "#bce3ff", 16) +
        copies(4, (j) => group(-67 + j * 45, 90 + 3 * Math.sin(j + v * 5), 1, face(j, 0.73))) +
        rect(-104, 121, 208, 29, red) +
        rect(-102, 126, 204, 6, cream) +
        rect(-24, 135, 49, 22, navy, 12) +
        copies(3, (j) => path(-21 + j * 12 + " 151l9-13 9 13Z", cream)),
      Math.sin(v * Math.PI) * 6,
    );
    s += tree(-16 + v * 22, 500, 1.55) + tree(393 - v * 17, 495, 1.2);
  }

  if (scene === "dinner") {
    s +=
      copies(25, (j) =>
        rect(-6 + 80 * (j - 10), 162 + 10 * Math.min(5, (j - 12) ** 2), 85, 246, "#cb3e59", 43),
      ) +
      rect(-805, 299, 2000, 106, "#b13248", 40) +
      copies(5, (j) =>
        group(
          40 + j * 78,
          278 + (j - 2) ** 2 * 7 + (j % 2 === 0 ? 190 * clamp(a * 2.3) : 0),
          1,
          face([4, 0, 2, 1, 3][j], 1.29),
          j * 6 - 12,
        ),
      ) +
      table("#ff9b72");

    const plate =
      ellipse(0, 6, 115, "#9b668c", 39) +
      ellipse(0, 2, 115, "#ffd9b1", 39) +
      ellipse(0, -6, 115, cream, 39) +
      ellipse(0, -6, 96, blue, 31) +
      ellipse(0, -6, 91, "#fffae7", 27);

    s += group(195, 403, 1, plate);
    s += group(
      195 - 70 * clamp(2 * a - 1),
      403,
      1 - clamp(2 * a - 1),
      copies(9, (j) =>
        group(
          -65 + j * 16,
          -12,
          1,
          ellipse(0, 0, 21, lemon, 14) +
            ellipse(0, -6, 9, red, 6) +
            path("0-9q-22 -23 -24-3Z", green),
          j * 72,
        ),
      ),
    );

    let cake =
      path("-93-53L76-95L92-4L-93 5Z", "#933551") +
      path("-93-53L76-49L76 9L-93 5Z", "#fbd05d") +
      path("-93-32L76-29V-14L-93-21Z", "#f55362") +
      path("-93-53L48-92Q93-75 76-49Z", cream) +
      copies(
        3,
        (j) =>
          ellipse(8 + j * 24, -72 - (j % 2) * 9, 13, red) +
          path(8 + j * 24 + " " + (-80 - (j % 2) * 9) + "l-12-11 13 4 10-10 -4 15Z", green),
      );

    s += group(
      265 - 70 * clamp(2 * a - 1),
      403,
      clamp(2 * a - 1),
      group(-22 - 6 * b, 4, 1, cake) +
        group(
          95 + 54 * (1 - b),
          -65 - 22 * b,
          1,
          stroke("0 0v-83M-10-84v24h20v-24", navy, 5),
          24 + 14 * b,
        ),
    );
  }

  if (scene === "couple") {
    s +=
      sun(272, 200) +
      copies(27, (j) =>
        group(
          (j - 9) * 90 - 140 * v,
          280,
          1,
          rect(0, -(j % 3) * 36, 93, 170, ["#fa8966", "#8076bf", "#ffc147"][j % 3], 30) +
            copies(3, (k) => rect(11 + k * 27, 15 - (j % 3) * 36, 14, 39, cream, 6)),
        ),
      ) +
      rect(-780, 378, 1950, 92, navy) +
      rect(-780, 364, 1950, 14, cream);

    let box = (x: number, y: number, z: number) =>
      group(
        x,
        y,
        z,
        rect(-43, -40, 86, 80, "#ed9849", 8) +
          rect(19, -40, 24, 80, "#c56230", 6) +
          rect(-15, -40, 16, 24, cream) +
          stroke("-21 21v-21m-7 7 7-7 7 7", ink, 3),
      );

    s += group(
      190 - 404 * a,
      354,
      1,
      rect(-163, -109, 208, 156, blue, 14) +
        path("40 -86H106L155-16V47H40Z", lemon) +
        path("61 -73H98L134-18H61Z", navy) +
        rect(-162, 22, 316, 16, cream) +
        wheel(-105, 44, 28) +
        wheel(100, 44, 28) +
        path("-60 -21Q-132 -68 -92-82Q-72-87 -60-64Q-28-102 -14-70Q-5-54-60-21", cream),
    );
    s += group(
      390 - 390 * a,
      0,
      1,
      plant(48, 357, 0.85) +
        group(127, 300, 1, face(0, 1.7)) +
        group(247, 297, 1, face(3, 1.65)) +
        box(113, 402, 1.25) +
        box(232, 406, 1) +
        box(189, 341, 0.66) +
        group(
          329,
          430 - 16 * b,
          1,
          rect(-5, -123, 10, 123, ink) +
            rect(-39, -6, 78, 10, ink, 6) +
            ellipse(0, -114, 21, cream) +
            path("-53-111L-32-179H31L55-111Z", lemon) +
            star(-50, -170, b * 1.3) +
            star(49, -143, b),
        ),
    );
  }

  if (scene === "event") {
    s +=
      path("-780 218Q-214 376 0 240Q145 116 390 216Q685 345 1170 205V470H-780Z", "#492172") +
      copies(37, (j) => rect(-7 + (j - 15) * 57, 258, 64, 200, navy, 32)) +
      ellipse(195, 412, 230, "#6341a7", 43) +
      stroke("-780 134Q-512 260-315 145T-10 151Q203 322 406 133Q573 264 746 153T1170 128", ink, 4) +
      copies(
        11,
        (j) =>
          ellipse(j * 40 - 6, 165 + Math.sin(j * 0.31) * 65, 8 + 3 * a, j % 2 ? lemon : cream) +
          ellipse(j * 40 - 6, 165 + Math.sin(j * 0.31) * 65, 17 + 4 * a, "#fffaae30"),
      );
    s +=
      group(62, 202, 1, path("0 0L-66 223H145Z", "#ffde7559"), -8 * v) +
      group(323, 207, 1, path("0 0L-152 233H71Z", "#ff7aa475"), 7 * v);
    s += copies(6, (j) =>
      group(
        41 + j * 61,
        356 + (j % 3) * 7 + (j !== 2 ? 180 * (1 - a) : 0) + Math.sin(j * 3 + v * 7) * 4,
        1,
        face([0, 5, 4, 7, 3, 2][j], 1.02),
        -9 + j * 3,
      ),
    );
    s +=
      group(
        158,
        403,
        1,
        group(
          10,
          4,
          1,
          ellipse(-18, 3, 33, red) +
            ellipse(20, 3, 26, red) +
            rect(26, -4, 105, 10, "#ca7841") +
            rect(107, -8, 27, 17, lemon, 5) +
            ellipse(0, 3, 13, ink) +
            stroke("-23 3h141", cream, 2),
          -15,
        ),
      ) +
      stroke("76 429V304l46 5", cream, 4) +
      ellipse(122, 309, 8, ink) +
      rect(-780, 426, 1950, 44, "#4b3595") +
      copies(63, (j) => ellipse(32 * (j - 25), 465 + Math.sin(j) * 9 - 10 * b, 20, navy)) +
      copies(22, (j) =>
        group(
          17 * j,
          260 + Math.sin(j * 31) * 92 + 50 * b,
          b,
          rect(0, 0, 8, 17, colors7[j % 6]),
          j * 31 + v * 50,
        ),
      );
  }

  if (scene === "group") {
    s +=
      sun(84, 202) +
      mount +
      rect(-780, 305, 1950, 165, "#048fb0") +
      copies(155, (j) =>
        stroke(
          ((j * 91) % 1950) - 780 + " " + (311 + ((j * 13) % 154)) + "h" + ((j % 3) * 13 + 7),
          "#76e4d7",
          3,
        ),
      );
    s += group(
      213 - 25 * v,
      260 - 14 * v,
      1 - 0.16 * a,
      rect(-117, -38, 234, 72, "#bf5a37", 18) +
        rect(-133, -76, 266, 51, navy, 25) +
        path("-57-25L0-85L57-25V35H-57Z", "#ffb947") +
        rect(-13, -12, 26, 46, ink) +
        copies(6, (j) => rect(-103 + j * 38, -17, 17, 24, cream)) +
        tree(-126, 40, 1.4) +
        tree(134, 37, 1.25),
    );
    s += group(
      0,
      -22 * a,
      1,
      path("-70 334Q-23 307 0 313Q194 282 390 303Q469 313 484 343Q130 371-70 334Z", "#ffc276") +
        copies(16, (j) =>
          group(
            25 + 48 * (j % 8),
            296 + 36 * Math.floor(j / 8),
            1,
            face(j === 1 ? 0 : j === 0 ? 1 : j, 0.61),
          ),
        ),
    );
    s += group(
      0,
      100 * a,
      1,
      rect(0, 382, 390, 38, "#b76a45") +
        rect(0, 382, 390, 10, "#ffc471") +
        copies(5, (j) => rect(j * 90 + 10, 413, 17, 50, "#683a30")),
    );
    s += copies(4, (j) =>
      group(
        51 + j * 96 + Math.sin(j + v * 4) * 6,
        370 + (j % 2) * 12 + 26 * a + 10 * b * (j % 2 ? 1 : -1),
        1,
        group(-19, -5, 1, face(j === 0 ? 8 : j, 0.63)) +
          group(17, -4, 1, face(j + 3, 0.63)) +
          group(
            0,
            15 + 160 * (1 - a),
            1,
            path("-49 0Q-35 45 45 14L52 0Z", j % 2 ? lemon : red) +
              stroke("-7-28l30 60", cream, 4) +
              rect(14, 22, 10, 21, cream, 4),
            j * 3,
          ),
        j % 2 ? 7 : -6,
      ),
    );
  }

  if (scene !== "couple" && scene !== "event") {
    let tag = (x: number, y: number, label: string, c: string, f: number) =>
      group(
        x,
        y,
        f,
        '<g transform="scale(1 ' +
          (compact ? 1.4 : 1) +
          ')">' +
          path(
            "-15-25H15A12.5 12.5 0 0 1 15 0H7C4 0 3 6 0 6S-4 0-7 0H-15A12.5 12.5 0 0 1-15-25Z",
            c === blue ? "#1255ce" : c,
          ) +
          '<text text-anchor="middle" y="-7" fill="white" font-size="15" font-weight="730">' +
          label.replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
          "</text></g>",
      );

    if (scene === "trip") {
      let f = clamp(v / 0.43) + clamp((v - 0.43) / 0.57) + clamp((v - 1) / 0.56);
      s += copies(4, (j) =>
        tag(
          153 + 51 * v - 67 + j * 45,
          266 - 14.5 * v + (j * 45 - 67) * Math.sin(v * Math.PI) * 0.105,
          [labels["You"], labels["Lily"], labels["Max"], labels["Jo"]][j],
          j === 0 ? blue : navy,
          v > 1.3 && v < 1.8 ? (j === 1 || j === 2 ? 0.76 : 0) : ease(1 - Math.abs(j - f)),
        ),
      );
    }

    if (scene === "dinner") {
      let f = ease((v - 0.02) / 0.45);
      s += tag(118, 244, labels["You"], blue, f) + tag(274, 235, labels["Ava"], navy, f);
      let g = ease((v - 1) * 2);
      s += copies(2, (j) =>
        group(
          159 + j * 156,
          263,
          g,
          (j === 1 ? '<g style="opacity:var(--split)">' : "<g>") +
            ellipse(0, 0, 13, cream) +
            ellipse(0, 0, 11, green) +
            stroke("-5 0l4 4 7-8", cream, 2.7) +
            "</g>",
        ),
      );
    }

    if (scene === "home")
      s += copies(3, (j) =>
        tag(
          99 + j * 96,
          279,
          [labels["You"], labels["Jess"], labels["Sam"]][j],
          j ? navy : blue,
          ease(a * 2 - 1),
        ),
      );

    if (scene === "group")
      s +=
        tag(73, 268 - 22 * a, labels["You"], blue, ease(v * 8)) +
        tag(
          224 + 6 * Math.sin(2 + v * 4),
          338 + 26 * a - 10 * b,
          labels["Leo"],
          navy,
          ease((a - 0.34) * 2),
        );
  }

  const bg = rect(-780, 0, 1950, 470, sky);

  const art = finish(
    s + copies(5, (j) => star((43 + j * 87) % 380, 133 + (j % 3) * 33, 0.35 + 0.42 * b)),
  );

  // Keep the skyline (around y=150 in the 470-unit scene) below the
  // midpoint on the final beat. The total uses the upper half.
  const inset = 140;

  return cast
    .replace(
      "</svg>",
      bg +
        '<g style="transform:translateY(calc(' +
        inset +
        "px * var(--beat4))) scaleY(calc(1 - " +
        inset / 470 +
        ' * var(--beat4)))">' +
        art +
        "</g></svg>",
    )
    .replace("0 0 100 100", "-780 0 1950 470");
}
