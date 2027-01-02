// Illustrative geography, in the simulation's 1000 × 600 coordinate space.
// Paths are local artwork. Roads and blocks are not real navigation data.
(() => {
  const shore = new Path2D(`
    M-40 -40 H490 Q476 1 482 12 Q486 21 478 33
    C469 47 481 63 474 76 Q467 86 453 96
    C444 102 448 114 437 120 Q421 130 420 143 L426 151
    Q428 166 415 175 Q409 179 412 186 Q418 191 413 201
    L402 211 Q390 210 380 222 L383 231 Q379 247 369 248
    L368 255 L365 257 L363 252 L355 257 L357 263 L346 271
    Q333 275 333 282 L337 287 L332 298 L320 307 L321 312
    Q304 313 290 307 Q249 289 236 273
    C228 268 214 271 203 260 Q192 252 191 233 Q190 217 171 210
    L146 199 L152 205 Q181 215 182 234 Q183 258 199 269
    Q208 278 221 278 Q234 278 248 295 Q268 316 296 326
    L326 335 L335 331 Q353 328 367 339 L373 352 L378 353
    Q378 362 364 370 L353 383 L347 380 L329 390 L316 391
    Q300 400 285 395 L271 399 L254 397 L249 404 L244 402
    L241 407 L220 407 Q215 403 211 411 Q202 420 175 421
    L162 429 Q145 432 123 446 L118 452 Q101 447 90 457
    L82 470 L85 491 L78 498 L68 496 Q62 509 39 520
    Q27 526 17 520 L-40 537 Z
    M611 -40 Q589 10 602 27 Q614 47 599 61
    Q590 65 593 74 Q605 84 593 96 L572 114
    L564 136 Q553 141 552 152 Q551 170 562 171
    C567 183 551 191 549 204 Q545 228 531 229
    L517 246 L518 260 L508 274 Q502 279 506 287 L497 295
    Q497 305 509 312 L510 326 L525 344 Q512 361 524 372
    L521 384 L534 396 L531 406 L545 412 L540 423 L528 416
    L526 420 L540 427 L538 432 L520 422 L518 426 L541 439
    L540 446 L533 448 L520 465 Q513 470 522 482 Q533 487 547 480
    Q561 499 570 478 Q585 476 583 492 L577 499 Q572 522 594 523
    L607 520 Q618 540 633 541 L647 554 L660 557 L672 571
    Q677 562 689 571 Q701 580 702 591 L711 598 L715 591
    Q741 613 758 612 L787 640 H1040 V-40 Z`);

  const parks = new Path2D(`
    M-10 31 Q23 10 43 37 T110 38 Q123 64 81 78 T30 123 L-10 101 Z
    M147 -10 L161 9 Q167 32 197 37 L194 51 L218 71 L246 47
    Q228 26 253 19 L240 -10 Z
    M417 53 L436 66 L428 79 L461 90 L445 105 L419 99 L398 68 Z
    M391 127 L413 135 L413 148 L382 163 Q368 150 374 144 Z
    M62 181 Q83 172 91 202 L117 222 L106 239 L81 227 Z
    M180 200 Q207 212 209 228 Q207 253 243 248 L236 266
    L214 265 Q187 251 187 225 Z
    M357 334 Q321 345 340 364 L371 357 Z
    M73 387 Q95 389 91 403 L65 429 L40 425 Z
    M709 -10 Q686 33 694 63 L734 79 L760 48 Q771 44 792 68
    T837 68 L825 29 L862 38 L867 -10 Z
    M587 29 Q651 25 647 44 T682 66 L653 86 L623 66 L613 42 Z
    M551 127 Q570 106 587 105 L601 141 Q585 151 607 173 L598 198
    L570 170 L581 156 L564 137 Z
    M804 192 Q817 161 858 170 L871 182 L859 202 L831 208 Z
    M535 295 Q552 269 573 272 L600 290 L595 306 L578 301 L571 316 Z
    M726 289 Q714 262 740 251 L775 240 L761 277 L779 288 L785 312 L763 337 Z
    M843 360 L871 381 L869 415 L853 408 L846 385 L823 367 Z
    M937 161 C929 135 968 121 984 109 L1010 101 V232 L972 224 L984 183 Z
    M618 430 L629 445 L615 470 L585 454 L601 445 Z
    M905 481 Q913 462 928 472 L943 490 L976 500 L945 511 L906 503 Z
    M677 560 Q700 529 717 559 L692 575 Z`);

  const arterials = new Path2D(`
    M-5 116 C69 135 112 102 160 113 S234 159 297 131
    Q322 120 361 139 Q391 154 432 153
    M42 -4 C57 102 174 73 188 157 S303 194 381 234
    M225 -4 Q252 53 315 93 T411 179
    M417 -4 L395 39 C368 59 357 111 341 130 S293 176 303 209
    Q310 225 291 250 L268 311
    M307 -4 Q325 30 302 43 C274 64 304 116 263 139 S206 187 221 212
    L226 236 Q229 251 213 274
    M-5 201 Q51 158 101 151 Q122 147 138 168
    C172 204 242 192 275 246 S310 282 319 309
    M116 -5 Q112 110 129 205 C131 243 101 260 104 282
    M-5 258 L83 269 Q148 301 177 265 L187 248
    M-5 318 Q61 327 122 302 S221 284 253 309 Q285 334 358 345
    M40 230 Q56 263 39 324 T21 460 L-3 482
    M-4 379 Q30 354 99 355 T229 342 Q266 335 310 351 L349 359
    M-5 443 Q50 406 125 387 Q168 372 197 392 L226 405
    M80 471 C122 411 174 365 152 278
    M239 403 L219 358 L177 298 L151 275
    M416 16 Q427 58 458 58 M618 61 Q647 63 677 96 M525 250 L583 226 Q615 218 629 235
    C646 254 651 255 675 247 L755 216 Q786 204 823 216
    C903 240 899 156 1006 153
    M580 152 Q611 150 655 180 C697 204 759 208 792 174 S869 120 898 144
    M613 -3 C695 89 711 145 650 180 S579 263 623 324
    Q670 393 595 470
    M556 450 Q575 397 550 362 T535 315 L557 228
    M540 413 L635 363 Q677 341 719 349 C766 359 822 300 866 291
    Q943 273 1005 287
    M588 508 Q697 429 770 473 T1006 458
    M678 571 C717 535 699 512 749 430 S834 409 881 376 L1005 312
    M602 61 Q638 84 652 113 L672 152
    M733 664 L801 546 Q836 514 813 463 T831 347
    Q860 305 853 234 T923 108 Q977 73 978 -4
    M862 -5 C838 72 927 53 959 111 L1007 120
    M760 491 Q869 539 930 604
    M627 541 Q667 491 666 453 L695 347 L675 247
    M947 603 C966 559 919 449 925 406 Q930 349 1006 361`);

  // Convex cells give each neighborhood a coherent, distinct street bearing.
  function neighborhoods(ctx) {
    let seed = 202612;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const sites = [];
    for (let y = -30; y < 680; y += 61) {
      for (let x = -32; x < 1100; x += 69) {
        sites.push([x + 44 * random(), y + 47 * random()]);
      }
    }
    for (const [x, y] of sites) {
      let poly = [[-80,-80], [80,-80], [80,80], [-80,80]];
      for (const [sx, sy] of sites) {
        const dx = sx - x, dy = sy - y;
        if ((!dx && !dy) || Math.abs(dx) > 165 || Math.abs(dy) > 165) continue;
        const half = (dx*dx + dy*dy)/2;
        const inside = ([u, v]) => half - u*dx - v*dy;
        const clipped = [];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i+1)%poly.length];
          const da = inside(a), db = inside(b);
          if (da >= 0) clipped.push(a);
          if ((da >= 0) !== (db >= 0)) {
            const t = da / (da - db);
            clipped.push([a[0] + t*(b[0]-a[0]), a[1] + t*(b[1]-a[1])]);
          }
        }
        poly = clipped;
      }

      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      for (const point of poly) ctx.lineTo(...point);
      ctx.closePath();
      ctx.clip();
      ctx.fillStyle = random() < .5 ? '#152b44' : '#13283f';
      ctx.fill();
      ctx.strokeStyle = '#233e57';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.rotate(random()*1.5 - .75);
      const gap = 4 + 6*random();
      ctx.lineWidth = .62;
      ctx.strokeStyle = '#203950';
      ctx.beginPath();
      for (let u = -65; u < 66; u += gap) {
        ctx.moveTo(u, -68);
        const bend = 6*random()-3;
        ctx.quadraticCurveTo(u+bend, -12, u+bend, 68);
        for (let v = -60; v < 61; v += gap*1.5) {
          if (random() < .15) continue;
          ctx.moveTo(u + bend/2, v);
          ctx.lineTo(u + bend/2 + gap, v + 1);
        }
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  window.drawAtlas = function drawAtlas(ctx) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const stroke = (path, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(path);
    };
    ctx.fillStyle = '#081b32';
    ctx.fillRect(0, 0, 1000, 600);
    stroke(shore, '#0a2038', 45);
    stroke(shore, '#0b253e', 21);
    stroke(shore, '#0d2944', 9);
    ctx.save();
    ctx.clip(shore);
    neighborhoods(ctx);
    ctx.fillStyle = '#143642';
    ctx.fill(parks);
    stroke(parks, '#1b414e', .9);
    stroke(arterials, '#13253c', 3);
    stroke(arterials, '#34516a', 1.25);
    stroke(shore, '#35536e', 12);
    stroke(shore, '#172f46', 9);
    ctx.restore();
    stroke(shore, '#428098', 1);

    for (const [x,y,angle,length] of [[458,58,.02,160], [390,153,-.005,190]]) {
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(angle);
      ctx.fillStyle = '#48657d';
      ctx.fillRect(0,-1.6,length,3.2);
      ctx.fillStyle = '#20384f';
      ctx.fillRect(0,-.7,length,1.4);
      ctx.fillStyle = '#648197';
      for (const u of [34, length-34]) ctx.fillRect(u,-4,2,8);
      ctx.restore();
    }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    function label(name, x, y, angle = 0, water = false) {
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(angle);
      ctx.font = '500 12px Arial,sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = water ? '#081b32' : '#142942';
      ctx.strokeText(name, 0, 0);
      ctx.fillStyle = water ? '#497489' : '#567189';
      ctx.fillText(name, 0, 0);
      ctx.restore();
    }
    label('Ş İ Ş L İ', 267, 88);
    label('B E Y O Ğ L U', 290, 229);
    label('F A T İ H', 264, 370);
    label('Ü S K Ü D A R', 639, 343);
    label('Ü M R A N İ Y E', 899, 177);
    label('K A D I K Ö Y', 840, 540);
    label('B O Ğ A Z İ Ç İ', 520, 106, -1.14, true);
    label('M A R M A R A   D E N İ Z İ', 352, 508, 0, true);
    ctx.restore();
  };
})();
