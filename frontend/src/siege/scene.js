// Canvas artwork and transitions adapted from Majdi's supplied Gemini prototype.
export function createScene(canvas, onPositions) {
    const WORLD_W = 1040, WORLD_H = 585;
    const STATUS = {NEW:'New', INVESTIGATING:'In Investigation', REVIEW:'Awaiting Review', REVISION:'Needs Revision', APPROVED:'Approved', RESOLVED:'Resolved'};
    const state = { theme: 'night', motionPaused: matchMedia('(prefers-reduced-motion: reduce)').matches };
    const CASTLES = [];
    let cases = [], frame = 0, layout = '';
    function finalizeCloseCase(id) { cases = cases.filter(c => c.id !== id); delete visualStates[id]; }
    function publishPositions() {
      onPositions(CASTLES.map(c=>({id:c.id,...worldToScreen(c.x,c.y+28)})), cases.filter(c=>c.status!==STATUS.RESOLVED).map(c=>({id:c.id,...worldToScreen(visualStates[c.id]?.hitX || 0, visualStates[c.id]?.hitY || 0)})));
    }
    const castleSlots = [
      {
        id: 'web-edge-04',
        name: 'web-edge-04',
        x: 158, y: 414,
        orbitCenter: { x: 158, y: 304 }, orbitRx: 88, orbitRy: 26,
        approachStart: { x: 26, y: 448 }, gateSpot: { x: 96, y: 418 },
        courtyardPad: { x: 230, y: 410 }, reviewPad: { x: 240, y: 408 },
        ballistaSpot: { x: 122, y: 356 }, towerSpot: { x: 158, y: 288 }
      },
      {
        id: 'prod-ssh-01',
        name: 'prod-ssh-01',
        x: 410, y: 318,
        orbitCenter: { x: 410, y: 208 }, orbitRx: 96, orbitRy: 28,
        approachStart: { x: 264, y: 364 }, gateSpot: { x: 342, y: 324 },
        courtyardPad: { x: 484, y: 314 }, reviewPad: { x: 494, y: 312 },
        ballistaSpot: { x: 374, y: 258 }, towerSpot: { x: 410, y: 192 }
      },
      {
        id: 'db-gateway-02',
        name: 'db-gateway-02',
        x: 614, y: 432,
        orbitCenter: { x: 614, y: 322 }, orbitRx: 88, orbitRy: 26,
        approachStart: { x: 468, y: 460 }, gateSpot: { x: 546, y: 436 },
        courtyardPad: { x: 688, y: 426 }, reviewPad: { x: 698, y: 424 },
        ballistaSpot: { x: 578, y: 372 }, towerSpot: { x: 614, y: 306 }
      },
      {
        id: 'bastion-kict-03',
        name: 'bastion-kict-03',
        x: 856, y: 334,
        orbitCenter: { x: 856, y: 224 }, orbitRx: 92, orbitRy: 26,
        approachStart: { x: 724, y: 382 }, gateSpot: { x: 788, y: 340 },
        courtyardPad: { x: 930, y: 328 }, reviewPad: { x: 940, y: 326 },
        ballistaSpot: { x: 820, y: 274 }, towerSpot: { x: 856, y: 208 }
      }
    ];

    const COZY_COTTAGES = [
      { x: 284, y: 338, chimneyX: 294, chimneyY: 316, flip: false },
      { x: 318, y: 446, chimneyX: 328, chimneyY: 424, flip: true },
      { x: 778, y: 438, chimneyX: 788, chimneyY: 416, flip: false }
    ];

    const COZY_LANTERNS = [
      { x: 78, y: 434 },
      { x: 214, y: 454 },
      { x: 266, y: 356 },
      { x: 348, y: 456 },
      { x: 462, y: 462 },
      { x: 508, y: 452 },
      { x: 738, y: 392 },
      { x: 824, y: 472 },
      { x: 112, y: 478 }
    ];

    const SPRITES = {
      castle: { night: null, dusk: null },
      dragon: { fly: [], inhale: [], fire: [], roar: [], net: [], caged: [] },
      ogre: { march: [], idle: [], windup: [], smash: [], roar: [], net: [], caged: [] }
    };

    function hexToRgb(hex) {
      return [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16)
      ];
    }

    // Directional Selective Outline Pass (Sel-Out):
    // - Bottom/Right shaded edges get dark material-tinted outline (NEVER #000000)
    // - Top/Left lit edges get broken rim-light highlights (moonlight silver or warm amber)
    function applySelectiveOutline(srcCanvas, darkHex, rimHex) {
      const w = srcCanvas.width;
      const h = srcCanvas.height;
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const octx = out.getContext('2d');
      octx.imageSmoothingEnabled = false;

      const sctx = srcCanvas.getContext('2d');
      const d = sctx.getImageData(0, 0, w, h).data;
      const res = octx.createImageData(w, h);
      const rd = res.data;

      const [dr, dg, db] = hexToRgb(darkHex);
      const [rr, rg, rb] = hexToRgb(rimHex);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (d[i + 3] > 100) {
            rd[i] = d[i]; rd[i + 1] = d[i + 1]; rd[i + 2] = d[i + 2]; rd[i + 3] = 255;
          } else {
            const up = y > 0 && d[i - w * 4 + 3] > 100;
            const dn = y < h - 1 && d[i + w * 4 + 3] > 100;
            const lf = x > 0 && d[i - 4 + 3] > 100;
            const rt = x < w - 1 && d[i + 4 + 3] > 100;
            if (up || lf) {
              // Shaded bottom/right silhouette edge -> colored sel-out
              rd[i] = dr; rd[i + 1] = dg; rd[i + 2] = db; rd[i + 3] = 255;
            } else if (dn || rt) {
              // Lit top/left silhouette edge -> broken rim light (intentional gaps)
              if (((x + y) & 3) !== 0) {
                rd[i] = rr; rd[i + 1] = rg; rd[i + 2] = rb; rd[i + 3] = 255;
              }
            }
          }
        }
      }
      octx.putImageData(res, 0, 0);
      return out;
    }

    function pxPoly(c, pts, fill) {
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(Math.round(pts[0][0]), Math.round(pts[0][1]));
      for (let i = 1; i < pts.length; i++) c.lineTo(Math.round(pts[i][0]), Math.round(pts[i][1]));
      c.closePath();
      c.fill();
    }

    function pxLine(c, x1, y1, x2, y2, w, col) {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(Math.round(x1), Math.round(y1));
      c.lineTo(Math.round(x2), Math.round(y2));
      c.stroke();
    }

    // Pixel-quantized stepped glow (ZERO radial gradients!)
    function drawPixelSteppedGlow(targetCtx, cx, cy, r, colInner, colMid, colOuter) {
      const ix = Math.round(cx), iy = Math.round(cy);
      const drawDisc = (rad, col) => {
        targetCtx.fillStyle = col;
        for (let dy = -rad; dy <= rad; dy += 2) {
          const span = Math.floor(Math.sqrt(rad * rad - dy * dy));
          targetCtx.fillRect(ix - span, iy + dy, span * 2, 2);
        }
      };
      if (colOuter) drawDisc(Math.round(r), colOuter);
      if (colMid) drawDisc(Math.round(r * 0.65), colMid);
      if (colInner) drawDisc(Math.round(r * 0.34), colInner);
    }

    /* --- A. CASTLE FORTRESS STAGE SPRITE (~176x150) --- */
    function bakeCastleFortress(isDusk) {
      const c = document.createElement('canvas');
      c.width = 176;
      c.height = 152;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;

      // 6-tone cool slate-grey masonry ramp
      const s0 = '#232a38';
      const s1 = '#364054';
      const s2 = '#525e73';
      const s3 = '#748296';
      const s4 = '#98a5b5';
      const s5 = isDusk ? '#e0c69a' : '#c4ccd4';

      const roof0 = '#1d2638';
      const roof1 = '#2d3b54';
      const roof2 = '#435675';
      const roof3 = isDusk ? '#c9a679' : '#7b91b0';

      const cx = 88;
      const baseY = 128;

      // 1. Craggy mossy cliff plateau
      pxPoly(g, [[12, baseY + 18], [22, baseY - 2], [154, baseY - 2], [164, baseY + 18], [148, baseY + 22], [28, baseY + 22]], s0);
      pxPoly(g, [[20, baseY + 12], [26, baseY], [150, baseY], [156, baseY + 12]], s1);
      pxPoly(g, [[26, baseY + 3], [58, baseY + 1], [120, baseY + 2], [148, baseY + 4], [144, baseY + 9], [32, baseY + 8]], s2);
      // Mossy turf clusters
      g.fillStyle = '#2d4730';
      g.fillRect(22, baseY - 3, 132, 4);
      g.fillStyle = '#476b42';
      g.fillRect(26, baseY - 3, 46, 2);
      g.fillRect(102, baseY - 3, 42, 2);

      // 2. Central Keep Spire (tallest back-center tower)
      g.fillStyle = s2; g.fillRect(cx - 22, baseY - 96, 44, 96);
      g.fillStyle = s1; g.fillRect(cx - 22, baseY - 96, 12, 96);
      g.fillStyle = s3; g.fillRect(cx + 8, baseY - 96, 10, 96);
      g.fillStyle = s4; g.fillRect(cx + 16, baseY - 96, 6, 96);
      // Ashlar brick clusters
      for (let by = baseY - 90; by < baseY - 4; by += 6) {
        g.fillStyle = s0; g.fillRect(cx - 21, by, 42, 1);
        const off = ((by / 6) % 2) * 8;
        g.fillStyle = s1; g.fillRect(cx - 14 + off, by + 1, 1, 5);
        g.fillStyle = s4; g.fillRect(cx + 4 + off, by + 1, 6, 2);
      }
      // Conical slate-blue-grey spire roof
      for (let ry = 0; ry < 32; ry++) {
        const hw = Math.max(1, Math.round((1 - ry / 32) * 26));
        const y = baseY - 96 - ry;
        g.fillStyle = roof1; g.fillRect(cx - hw, y, hw * 2, 1);
        g.fillStyle = roof0; g.fillRect(cx - hw, y, Math.max(2, Math.round(hw * 0.45)), 1);
        g.fillStyle = roof2; g.fillRect(cx + Math.round(hw * 0.2), y, Math.max(1, Math.round(hw * 0.5)), 1);
        if (hw > 3) { g.fillStyle = roof3; g.fillRect(cx + hw - 2, y, 2, 1); }
      }
      // Spire battlements
      for (let bx = -24; bx <= 20; bx += 6) {
        g.fillStyle = s3; g.fillRect(cx + bx, baseY - 98, 4, 4);
        g.fillStyle = s5; g.fillRect(cx + bx + 2, baseY - 98, 2, 2);
      }

      // 3. Left & Right Flanking Turrets
      [-46, 30].forEach((txOff, idx) => {
        const tx = cx + txOff;
        g.fillStyle = s2; g.fillRect(tx, baseY - 72, 22, 72);
        g.fillStyle = s1; g.fillRect(tx, baseY - 72, 6, 72);
        g.fillStyle = s3; g.fillRect(tx + 14, baseY - 72, 6, 72);
        g.fillStyle = s4; g.fillRect(tx + 19, baseY - 72, 3, 72);
        for (let by = baseY - 66; by < baseY; by += 6) {
          g.fillStyle = s0; g.fillRect(tx, by, 22, 1);
        }
        // Conical turret roof
        for (let ry = 0; ry < 22; ry++) {
          const hw = Math.max(1, Math.round((1 - ry / 22) * 14));
          const y = baseY - 72 - ry;
          g.fillStyle = roof1; g.fillRect(tx + 11 - hw, y, hw * 2, 1);
          g.fillStyle = roof0; g.fillRect(tx + 11 - hw, y, Math.max(1, Math.round(hw * 0.4)), 1);
          g.fillStyle = roof2; g.fillRect(tx + 11 + Math.round(hw * 0.2), y, Math.max(1, Math.round(hw * 0.5)), 1);
        }
        // Crenellations
        for (let bx = -2; bx <= 20; bx += 6) {
          g.fillStyle = s3; g.fillRect(tx + bx, baseY - 75, 4, 4);
        }
        // Rooftop fire brazier bowl
        g.fillStyle = '#2d3340'; g.fillRect(tx + 6, baseY - 77, 10, 3);
      });

      // 4. Main Curtain Wall & Crenellated Battlements
      g.fillStyle = s2; g.fillRect(cx - 56, baseY - 46, 112, 46);
      g.fillStyle = s1; g.fillRect(cx - 56, baseY - 46, 14, 46);
      g.fillStyle = s3; g.fillRect(cx + 38, baseY - 46, 14, 46);
      g.fillStyle = s4; g.fillRect(cx + 50, baseY - 46, 6, 46);
      for (let by = baseY - 40; by < baseY; by += 6) {
        g.fillStyle = s0; g.fillRect(cx - 56, by, 112, 1);
      }
      for (let bx = -58; bx <= 52; bx += 7) {
        g.fillStyle = s2; g.fillRect(cx + bx, baseY - 52, 5, 6);
        g.fillStyle = s4; g.fillRect(cx + bx + 2, baseY - 52, 3, 3);
      }

      // 5. Gargoyle Crests flanking central gatehouse
      [-24, 18].forEach(gxOff => {
        const gx = cx + gxOff;
        g.fillStyle = s0; g.fillRect(gx, baseY - 58, 6, 6);
        g.fillStyle = s3; g.fillRect(gx + 1, baseY - 57, 4, 4);
        g.fillStyle = s4; g.fillRect(gx - 2, baseY - 60, 3, 3);
        g.fillStyle = s4; g.fillRect(gx + 5, baseY - 60, 3, 3);
      });

      // 6. Gothic Arched Iron Portcullis Gatehouse + Wooden Drawbridge & Chains
      g.fillStyle = '#151a24';
      g.fillRect(cx - 18, baseY - 26, 36, 26);
      pxPoly(g, [[cx - 18, baseY - 26], [cx - 12, baseY - 34], [cx + 12, baseY - 34], [cx + 18, baseY - 26]], '#151a24');
      // Iron portcullis lattice
      g.fillStyle = '#525e73';
      for (let gx = -14; gx <= 14; gx += 5) g.fillRect(cx + gx, baseY - 32, 1, 30);
      for (let gy = -24; gy <= -6; gy += 6) g.fillRect(cx - 16, baseY + gy, 32, 1);

      // Wooden Drawbridge extending forward with iron chains
      pxPoly(g, [[cx - 16, baseY - 1], [cx + 16, baseY - 1], [cx + 24, baseY + 12], [cx - 24, baseY + 12]], '#4d3221');
      pxPoly(g, [[cx - 14, baseY + 1], [cx + 14, baseY + 1], [cx + 21, baseY + 10], [cx - 21, baseY + 10]], '#754e34');
      g.fillStyle = '#332015';
      g.fillRect(cx - 18, baseY + 4, 36, 1);
      g.fillRect(cx - 20, baseY + 8, 40, 1);
      // Iron chains
      pxLine(g, cx - 16, baseY - 22, cx - 22, baseY + 9, 1.5, '#748296');
      pxLine(g, cx + 16, baseY - 22, cx + 22, baseY + 9, 1.5, '#748296');

      // 7. Twisted Gnarled Dead Tree Roots gripping lower-left stonework
      pxLine(g, 32, baseY + 12, 38, baseY - 16, 4, '#2b201b');
      pxLine(g, 38, baseY - 16, 46, baseY - 26, 2.5, '#3d2d24');
      pxLine(g, 38, baseY - 10, 26, baseY - 22, 2.5, '#3d2d24');
      pxLine(g, 34, baseY + 6, 48, baseY + 12, 2.5, '#2b201b');
      pxLine(g, 32, baseY + 8, 22, baseY + 14, 2, '#3d2d24');
      // 8. Arched Stained-Amber Windows (warm cozy hearth glow)
      [[cx - 8, baseY - 76, 5, 11], [cx + 3, baseY - 76, 5, 11], [cx - 3, baseY - 56, 6, 10], [cx - 38, baseY - 56, 4, 9], [cx + 38, baseY - 56, 4, 9], [cx - 34, baseY - 26, 4, 8], [cx + 34, baseY - 26, 4, 8]].forEach(([wx, wy, ww, wh]) => {
        g.fillStyle = '#9a430a'; g.fillRect(wx - 1, wy - 1, ww + 2, wh + 2);
        g.fillStyle = '#d97706'; g.fillRect(wx, wy, ww, wh);
        g.fillStyle = '#fbbf24'; g.fillRect(wx + 1, wy + 1, Math.max(1, ww - 2), wh - 2);
        g.fillStyle = '#fef3c7'; g.fillRect(wx + 1, wy + 2, Math.max(1, ww - 2), 4);
      });

      // 9. Rooftop Ballista Turret (left battlement)
      g.fillStyle = '#3d2618'; g.fillRect(cx - 42, baseY - 50, 12, 4);
      g.fillStyle = '#98a5b5'; g.fillRect(cx - 44, baseY - 54, 16, 2);
      g.fillStyle = '#c4ccd4'; g.fillRect(cx - 37, baseY - 57, 2, 7);

      return applySelectiveOutline(c, '#1e2433', isDusk ? '#f5c469' : '#a8bed4');
    }

    /* --- B. NAGA API (FIRE DRAGON) 156x124 BOSS SPRITE SHEET --- */
    function renderDragonFrame(phase, mode) {
      const c = document.createElement('canvas');
      c.width = 156;
      c.height = 124;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;

      const isInhale = mode === 'inhale';
      const isFire = mode === 'fire';
      const isRoar = mode === 'roar';
      const isNet = mode === 'net';
      const isCage = mode === 'cage';
      const ang = phase * Math.PI * 2;
      const wingLift = (isNet || isCage) ? -0.32 + Math.sin(ang) * 0.1 : Math.sin(ang);
      const bob = (isNet || isCage) ? 10 + Math.sin(ang) * 1.5 : Math.cos(ang) * 3;
      const cx = 78;
      const cy = 66 + bob;

      // 5-tone crimson-rust armored scales
      const sc0 = '#33151a';
      const sc1 = '#5e2124';
      const sc2 = '#8f312b';
      const sc3 = '#c44c33';
      const sc4 = '#e67e45';
      // Molten-gold chest & belly plates
      const mg0 = '#8a3c19';
      const mg1 = '#d97a26';
      const mg2 = '#f2a833';
      const mg3 = '#fff8c4';
      // Backlit wing membrane
      const mb0 = '#7a251c';
      const mb1 = '#c44929';
      const mb2 = '#e87f3c';
      // Charcoal horns & spines
      const hr0 = '#2b252c';
      const hr1 = '#524952';
      const hr2 = '#8f848c';

      // 1. FAR ARTICULATED WING (backlit, tattered edges)
      const fElbX = cx - 8 + wingLift * 6;
      const fElbY = cy - 22 - wingLift * 20;
      const fTipX = cx - 42 - wingLift * 10;
      const fTipY = cy - 30 - wingLift * 24;
      pxPoly(g, [[cx + 2, cy - 8], [fElbX, fElbY], [fTipX, fTipY], [cx - 30, cy - 6 - wingLift * 14], [cx - 12, cy + 4 - wingLift * 8]], sc0);
      pxPoly(g, [[fElbX, fElbY], [fTipX + 6, fTipY + 6], [cx - 26, cy - 6 - wingLift * 12], [cx - 10, cy]], mb0);
      pxLine(g, cx + 2, cy - 8, fElbX, fElbY, 4, sc1);
      pxLine(g, fElbX, fElbY, fTipX, fTipY, 3, sc2);

      // 2. LONG SINUOUS SPIKED WHIP-TAIL
      const tPts = [];
      for (let i = 0; i <= 8; i++) {
        tPts.push([
          cx - 18 - i * 6.8,
          cy + 4 + Math.sin(ang - i * 0.6) * (isNet ? 2 : 6.5) + i * 0.8
        ]);
      }
      for (let i = 0; i < tPts.length - 1; i++) {
        const w = Math.max(2, 8.5 - i * 0.8);
        pxLine(g, tPts[i][0], tPts[i][1], tPts[i + 1][0], tPts[i + 1][1], w, sc1);
        pxLine(g, tPts[i][0], tPts[i][1] - 1.5, tPts[i + 1][0], tPts[i + 1][1] - 1.5, Math.max(1, w * 0.5), sc3);
        if (i % 2 === 0) {
          pxPoly(g, [[tPts[i][0], tPts[i][1] - 3], [tPts[i][0] - 2, tPts[i][1] - 8], [tPts[i][0] + 2, tPts[i][1] - 3]], hr1);
        }
      }
      const lt = tPts[tPts.length - 1];
      pxPoly(g, [[lt[0], lt[1]], [lt[0] - 8, lt[1] - 5], [lt[0] - 14, lt[1] + 1], [lt[0] - 7, lt[1] + 6]], sc3);

      // 3. MUSCULAR CLAWED HIND & FORE LEGS
      pxPoly(g, [[cx - 20, cy + 6], [cx - 8, cy + 6], [cx - 12, cy + 20], [cx - 24, cy + 18]], sc1);
      pxPoly(g, [[cx - 18, cy + 18], [cx - 10, cy + 18], [cx - 6, cy + 28], [cx - 16, cy + 28]], sc2);
      g.fillStyle = hr2; g.fillRect(Math.round(cx - 8), Math.round(cy + 27), 3, 3); g.fillRect(Math.round(cx - 14), Math.round(cy + 27), 3, 3);

      pxPoly(g, [[cx + 10, cy + 8], [cx + 20, cy + 8], [cx + 22, cy + 22], [cx + 12, cy + 22]], sc2);
      g.fillStyle = hr2; g.fillRect(Math.round(cx + 19), Math.round(cy + 21), 3, 3); g.fillRect(Math.round(cx + 14), Math.round(cy + 22), 3, 3);

      // 4. ARMORED TORSO & GLOWING MOLTEN-GOLD CHEST/BELLY PLATES
      pxPoly(g, [
        [cx - 24, cy - 2], [cx - 8, cy - 12], [cx + 16, cy - 10],
        [cx + 24, cy + 2], [cx + 14, cy + 14], [cx - 10, cy + 14], [cx - 24, cy + 8]
      ], sc2);
      pxPoly(g, [[cx - 18, cy - 8], [cx + 14, cy - 9], [cx + 20, cy - 2], [cx - 12, cy]], sc3);
      pxLine(g, cx - 12, cy - 10, cx + 16, cy - 9, 2, sc4);

      // Glowing molten-gold chest & segmented belly plates
      const chestGlow = (isInhale || isFire) ? mg3 : mg2;
      for (let b = 0; b < 6; b++) {
        const bx = cx - 12 + b * 5.5;
        const by = cy + 6 + (b === 3 ? 1 : 0);
        g.fillStyle = mg0; g.fillRect(Math.round(bx), Math.round(by), 5, 6);
        g.fillStyle = mg1; g.fillRect(Math.round(bx), Math.round(by), 4, 5);
        g.fillStyle = chestGlow; g.fillRect(Math.round(bx + 1), Math.round(by + 1), 3, 3);
      }
      if (isInhale || isFire) {
        g.fillStyle = mg3;
        g.fillRect(Math.round(cx + 10), Math.round(cy + 2), 8, 6);
      }

      // Jagged dorsal spines
      for (let s = 0; s < 7; s++) {
        const sx = cx - 20 + s * 6;
        const sy = cy - 11 - (s === 3 ? 2 : 0);
        pxPoly(g, [[sx, sy + 3], [sx + 2, sy - 4], [sx + 5, sy + 3]], hr1);
      }

      // 5. SINUOUS ARCHED NECK & FIERCE SCULPTED HEAD
      const nx = cx + 26;
      const ny = cy - 14 + (isFire || isRoar ? -4 : Math.sin(ang) * 2);
      pxPoly(g, [[cx + 12, cy - 8], [nx + 4, ny - 4], [nx + 6, ny + 6], [cx + 18, cy + 8]], sc2);
      pxPoly(g, [[cx + 14, cy - 6], [nx + 3, ny - 4], [nx + 4, ny], [cx + 18, cy]], sc3);
      g.fillStyle = chestGlow;
      g.fillRect(Math.round(cx + 20), Math.round(cy - 1), 4, 3);
      g.fillRect(Math.round(cx + 24), Math.round(cy - 6), 4, 3);

      const hx = nx + 6;
      const hy = ny - 3;
      // Twin swept-back dark charcoal curved horns
      pxPoly(g, [[hx - 2, hy - 5], [hx - 18, hy - 16], [hx - 9, hy - 4]], hr0);
      pxPoly(g, [[hx - 3, hy - 5], [hx - 16, hy - 14], [hx - 8, hy - 6]], hr1);
      pxPoly(g, [[hx + 2, hy - 6], [hx - 12, hy - 19], [hx - 4, hy - 5]], hr1);
      // Upper skull & snout
      pxPoly(g, [
        [hx - 6, hy - 5], [hx + 8, hy - 8], [hx + 22, hy - 3],
        [hx + 24, hy + 2], [hx + 6, hy + 3], [hx - 6, hy + 3]
      ], sc2);
      pxPoly(g, [[hx - 4, hy - 5], [hx + 8, hy - 7], [hx + 20, hy - 3], [hx + 6, hy - 1]], sc3);
      g.fillStyle = sc4; g.fillRect(Math.round(hx + 3), Math.round(hy - 8), 9, 2);

      // Hinged Lower Jaw
      const jawOpen = isFire ? 9 : (isInhale || isRoar ? 7 : 2);
      if (isFire || isInhale) {
        pxPoly(g, [[hx + 4, hy + 1], [hx + 20, hy], [hx + 18, hy + jawOpen + 1], [hx + 4, hy + jawOpen]], mg3);
        g.fillStyle = '#f97316'; g.fillRect(Math.round(hx + 7), Math.round(hy + 2), 9, 3);
      }
      pxPoly(g, [[hx - 2, hy + 3], [hx + 19, hy + 3 + jawOpen], [hx + 16, hy + 6 + jawOpen], [hx - 4, hy + 6]], sc1);
      // Glowing molten eye
      g.fillStyle = sc0; g.fillRect(Math.round(hx + 4), Math.round(hy - 4), 6, 3);
      g.fillStyle = mg3; g.fillRect(Math.round(hx + 6), Math.round(hy - 3), 3, 2);

      // 6. NEAR MASSIVE ARTICULATED BAT-LIKE WING (backlit torn membrane)
      const shX = cx + 4, shY = cy - 5;
      const elX = cx - 8 + wingLift * 8, elY = cy - 18 - wingLift * 18;
      const wrX = cx + 8 + wingLift * 6, wrY = cy - 30 - wingLift * 22;
      const t1X = cx - 32 - wingLift * 12, t1Y = cy - 36 - wingLift * 22;
      const t2X = cx - 36 - wingLift * 6, t2Y = cy - 12 - wingLift * 16;
      const t3X = cx - 22, t3Y = cy + 6 - wingLift * 10;

      pxPoly(g, [[shX, shY], [elX, elY], [wrX, wrY], [t1X, t1Y], [t2X, t2Y], [t3X, t3Y]], mb0);
      pxPoly(g, [[elX, elY], [wrX, wrY], [t1X + 6, t1Y + 6], [t2X + 7, t2Y + 3], [t3X + 4, t3Y - 3]], mb1);
      pxPoly(g, [[wrX - 2, wrY + 4], [t1X + 14, t1Y + 12], [t2X + 14, t2Y + 4]], mb2);
      // Bone arms & splayed wing fingers
      pxLine(g, wrX, wrY, t1X, t1Y, 3, sc3);
      pxLine(g, wrX, wrY, t2X, t2Y, 2.5, sc2);
      pxLine(g, wrX, wrY, t3X, t3Y, 2, sc1);
      pxLine(g, shX, shY, elX, elY, 4.5, sc2);
      pxLine(g, elX, elY, wrX, wrY, 3.8, sc3);
      pxLine(g, elX, elY - 1.5, wrX, wrY - 1.5, 1.5, sc4);
      g.fillStyle = hr2; g.fillRect(Math.round(wrX + 2), Math.round(wrY - 5), 3, 4);

      return applySelectiveOutline(c, '#2d161b', '#f5c469');
    }

    /* --- C. OGRE BRUTE 108x108 BOSS SPRITE SHEET --- */
    function renderOgreFrame(phase, mode) {
      const c = document.createElement('canvas');
      c.width = 108;
      c.height = 108;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;

      const isMarch = mode === 'march';
      const isWindup = mode === 'windup';
      const isSmash = mode === 'smash';
      const isRoar = mode === 'roar';
      const isNet = mode === 'net';
      const isCage = mode === 'cage';
      const ang = phase * Math.PI * 2;

      // 5-tone olive-moss green skin
      const sk0 = '#2c3a22';
      const sk1 = '#455930';
      const sk2 = '#647d41';
      const sk3 = '#87a359';
      const sk4 = '#b2c97e';
      // Sharp specular steel
      const st0 = '#2f3744';
      const st1 = '#56647a';
      const st2 = '#8c9db5';
      const st3 = '#c8d3e0';
      // Weathered brown leather & fur
      const lt0 = '#362116';
      const lt1 = '#5c3824';
      const lt2 = '#855336';
      const fur = '#9c7853';

      const cx = 52;
      const groundY = 98;
      const kneel = (isNet || isCage) ? 11 : 0;
      const bob = isMarch ? Math.abs(Math.sin(ang)) * -4 : (isRoar ? -2 : Math.sin(ang) * 1.2);
      const stride = isMarch ? Math.sin(ang) * 10 : 0;

      // 1. HEAVY MUSCULAR LEGS & WRAPPED LEATHER SHIN GUARDS
      [cx - 12 + stride, cx + 10 - stride].forEach((lx, idx) => {
        pxPoly(g, [[lx - 6, groundY - 26 + kneel], [lx + 6, groundY - 26 + kneel], [lx + 7, groundY - 10], [lx - 6, groundY - 10]], idx === 0 ? sk1 : sk2);
        if (idx === 1) pxPoly(g, [[lx - 2, groundY - 24 + kneel], [lx + 5, groundY - 24 + kneel], [lx + 4, groundY - 12], [lx - 1, groundY - 12]], sk3);
        // Wrapped leather shin guard & foot
        pxPoly(g, [[lx - 7, groundY - 12], [lx + 8, groundY - 12], [lx + 9, groundY - 2], [lx - 7, groundY - 2]], lt1);
        g.fillStyle = lt0; g.fillRect(Math.round(lx - 7), Math.round(groundY - 8), 15, 2);
        g.fillStyle = sk2; g.fillRect(Math.round(lx - 6), Math.round(groundY - 3), 13, 3);
      });

      // 2. RAGGED BROWN FUR LOINCLOTH & HEXAGONAL STEEL BELT BUCKLE
      const waistY = groundY - 30 + kneel + bob;
      pxPoly(g, [[cx - 18, waistY], [cx + 18, waistY], [cx + 21, waistY + 15], [cx + 6, waistY + 11], [cx - 5, waistY + 17], [cx - 20, waistY + 13]], lt1);
      pxPoly(g, [[cx - 15, waistY + 2], [cx + 15, waistY + 2], [cx + 14, waistY + 9], [cx - 14, waistY + 9]], fur);
      g.fillStyle = lt0; g.fillRect(cx - 18, Math.round(waistY - 3), 36, 5);
      // Hexagonal steel belt buckle
      pxPoly(g, [[cx - 5, waistY - 4], [cx + 5, waistY - 4], [cx + 7, waistY], [cx + 5, waistY + 4], [cx - 5, waistY + 4], [cx - 7, waistY]], st2);
      g.fillStyle = st3; g.fillRect(cx - 3, Math.round(waistY - 2), 6, 3);

      // 3. MASSIVE HUNCHED TORSO, BATTLE SCARS & DIAGONAL CHEST STRAP
      const torsoTop = waistY - 28;
      pxPoly(g, [
        [cx - 19, waistY], [cx - 24, torsoTop + 7], [cx - 14, torsoTop - 4],
        [cx + 14, torsoTop - 4], [cx + 24, torsoTop + 7], [cx + 18, waistY]
      ], sk2);
      // Sculpted pectorals & abs
      pxPoly(g, [[cx - 17, torsoTop + 5], [cx - 2, torsoTop + 5], [cx - 3, torsoTop + 15], [cx - 15, torsoTop + 14]], sk3);
      pxPoly(g, [[cx + 2, torsoTop + 5], [cx + 17, torsoTop + 5], [cx + 15, torsoTop + 14], [cx + 3, torsoTop + 15]], sk3);
      g.fillStyle = sk4; g.fillRect(cx + 5, Math.round(torsoTop + 6), 8, 3);
      pxPoly(g, [[cx - 19, waistY - 1], [cx - 12, torsoTop + 14], [cx - 22, torsoTop + 8]], sk0);
      // Battle scar
      pxLine(g, cx + 6, torsoTop + 12, cx + 12, torsoTop + 17, 1.2, '#b8a878');
      // Diagonal leather chest strap + iron ring
      pxLine(g, cx - 17, torsoTop + 2, cx + 16, waistY - 2, 4.5, lt1);
      g.fillStyle = st2; g.fillRect(cx - 6, Math.round(torsoTop + 10), 6, 6);
      g.fillStyle = sk2; g.fillRect(cx - 4, Math.round(torsoTop + 12), 2, 2);

      // 4. HEAD (TOPKNOT PONYTAIL, BEARD, GLOWING AMBER EYES, IVORY TUSKS)
      const headY = torsoTop - 6;
      // Dark windswept topknot ponytail
      pxPoly(g, [[cx - 4, headY - 9], [cx - 13, headY - 15], [cx - 16, headY - 8], [cx - 7, headY - 6]], '#1f1c24');
      pxPoly(g, [[cx - 9, headY - 9], [cx + 9, headY - 9], [cx + 11, headY + 6], [cx + 7, headY + 11], [cx - 7, headY + 11], [cx - 11, headY + 6]], sk2);
      pxPoly(g, [[cx - 8, headY - 9], [cx + 8, headY - 9], [cx + 9, headY - 3], [cx - 9, headY - 3]], sk3);
      g.fillStyle = sk4; g.fillRect(cx - 4, Math.round(headY - 9), 9, 2);
      // Beard
      pxPoly(g, [[cx - 9, headY + 4], [cx + 9, headY + 4], [cx + 7, headY + 12], [cx - 7, headY + 12]], '#262126');
      // Heavy brow & glowing amber eyes
      g.fillStyle = sk0; g.fillRect(cx - 8, Math.round(headY - 3), 16, 4);
      g.fillStyle = '#fbbf24'; g.fillRect(cx - 5, Math.round(headY - 2), 3, 2);
      g.fillStyle = '#fbbf24'; g.fillRect(cx + 3, Math.round(headY - 2), 3, 2);
      // Mouth & protruding lower ivory tusks
      if (isWindup || isRoar) {
        g.fillStyle = '#3b151a'; g.fillRect(cx - 6, Math.round(headY + 3), 12, 5);
      }
      g.fillStyle = '#f5eedc';
      g.fillRect(cx - 6, Math.round(headY + 2), 2, 5);
      g.fillRect(cx + 4, Math.round(headY + 2), 2, 5);

      // 5. SPIKED WEATHERED BROWN LEATHER RIGHT PAULDRON (with bone spikes)
      const px = cx - 20, py = torsoTop + 5;
      pxPoly(g, [[px - 10, py - 6], [px + 10, py - 6], [px + 11, py + 7], [px - 11, py + 7]], lt1);
      pxPoly(g, [[px - 8, py - 6], [px + 8, py - 6], [px + 7, py - 1], [px - 7, py - 1]], lt2);
      // Bone spikes
      pxPoly(g, [[px - 6, py - 6], [px - 4, py - 14], [px - 1, py - 6]], '#e6dec8');
      pxPoly(g, [[px + 1, py - 6], [px + 4, py - 13], [px + 7, py - 6]], '#e6dec8');

      // 6. LEFT ARM WITH SHARP SPECULAR STEEL-STUDDED BRACER
      pxPoly(g, [[cx - 25, torsoTop + 10], [cx - 17, torsoTop + 10], [cx - 19, torsoTop + 29], [cx - 29, torsoTop + 27]], sk1);
      g.fillStyle = st1; g.fillRect(cx - 29, Math.round(torsoTop + 20), 11, 8);
      g.fillStyle = st3; g.fillRect(cx - 27, Math.round(torsoTop + 21), 3, 2); g.fillRect(cx - 22, Math.round(torsoTop + 25), 3, 2);

      // 7. RIGHT ARM & MASSIVE IRON-BANDED SPIKED WOODEN WAR CLUB + SMEAR ARC
      let clubAng = -0.55;
      if (isMarch) clubAng = -0.55 + Math.sin(ang) * 0.25;
      else if (isWindup) clubAng = -2.15;
      else if (isSmash) clubAng = 1.28;
      else if (isRoar) clubAng = 0.85;

      // Refined crisp pixel-art cream-gold motion smear arc during F3 Smash!
      if (isSmash) {
        pxPoly(g, [
          [cx + 6, torsoTop - 24], [cx + 34, torsoTop - 16], [cx + 48, torsoTop + 10],
          [cx + 46, torsoTop + 34], [cx + 34, torsoTop + 34], [cx + 32, torsoTop + 12], [cx + 22, torsoTop - 8]
        ], '#b88c4a');
        pxPoly(g, [
          [cx + 14, torsoTop - 20], [cx + 36, torsoTop - 12], [cx + 46, torsoTop + 12],
          [cx + 42, torsoTop + 32], [cx + 36, torsoTop + 30], [cx + 36, torsoTop + 12], [cx + 26, torsoTop - 6]
        ], '#e8c67c');
        pxPoly(g, [
          [cx + 24, torsoTop - 14], [cx + 40, torsoTop - 4], [cx + 45, torsoTop + 16], [cx + 40, torsoTop + 28], [cx + 39, torsoTop + 12]
        ], '#fff6d1');
      }

      if (!isNet && !isCage) {
        g.save();
        g.translate(cx + 20, Math.round(torsoTop + 13));
        g.rotate(clubAng);
        // Sculpted forearm & steel-studded bracer
        pxPoly(g, [[-5, -2], [5, -2], [6, 15], [-5, 15]], sk2);
        g.fillStyle = st1; g.fillRect(-6, 9, 12, 7);
        g.fillStyle = st3; g.fillRect(-4, 11, 3, 2); g.fillRect(2, 11, 3, 2);
        // Massive iron-banded spiked wooden war club
        pxPoly(g, [[-3, 12], [3, 12], [7, -42], [-7, -42]], lt1);
        pxPoly(g, [[-1, 10], [3, 10], [5, -40], [0, -40]], lt2);
        // Iron bands
        g.fillStyle = st1; g.fillRect(-6, -34, 12, 4); g.fillRect(-5, -20, 10, 4);
        g.fillStyle = st3; g.fillRect(-4, -34, 5, 2); g.fillRect(-3, -20, 4, 2);
        // Club spikes
        pxPoly(g, [[-6, -33], [-12, -31], [-6, -29]], st3);
        pxPoly(g, [[6, -33], [12, -31], [6, -29]], st3);
        pxPoly(g, [[-5, -19], [-10, -17], [-5, -15]], st2);
        pxPoly(g, [[5, -19], [10, -17], [5, -15]], st2);
        pxPoly(g, [[-2, -42], [0, -48], [2, -42]], st3);
        g.restore();
      } else {
        pxPoly(g, [[cx + 17, torsoTop + 10], [cx + 25, torsoTop + 10], [cx + 28, torsoTop + 27], [cx + 18, torsoTop + 29]], sk2);
        g.fillStyle = st1; g.fillRect(cx + 18, Math.round(torsoTop + 20), 11, 8);
      }

      return applySelectiveOutline(c, '#1c2618', '#a8bed4');
    }

    /* --- D. DEDICATED COMPACT CAGED DRAGON (56x42) — ZERO CLIPPING --- */
    function renderCagedDragonFrame(phase) {
      const c = document.createElement('canvas');
      c.width = 56;
      c.height = 42;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;

      const breathe = Math.sin(phase * Math.PI * 2) > 0 ? 1 : 0;
      const sc0 = '#33151a', sc1 = '#5e2124', sc2 = '#8f312b', sc3 = '#c44c33', sc4 = '#e67e45';
      const mg1 = '#d97a26', mg2 = '#f2a833', mg3 = '#fff8c4';
      const mb1 = '#c44929', hr1 = '#524952', hr2 = '#8f848c';

      // Feet strictly rest at y = 40 (feetY === cageFloorTopY, 1px sel-out at 41)
      const fy = 40;

      // 1. Tail curled tightly forward around hind legs (strictly inside x: 6..50)
      pxPoly(g, [[38, fy - 4], [49, fy - 6], [51, fy - 12], [47, fy - 16], [42, fy - 12], [45, fy - 9], [36, fy - 8]], sc1);
      pxPoly(g, [[46, fy - 16], [51, fy - 18], [49, fy - 12]], sc3);

      // 2. Crouched haunches & tucked forelegs resting flat on floor
      pxPoly(g, [[28, fy - 14], [42, fy - 12], [42, fy - 1], [30, fy - 1]], sc1);
      pxPoly(g, [[12, fy - 10], [22, fy - 10], [22, fy - 1], [11, fy - 1]], sc2);
      g.fillStyle = hr2;
      g.fillRect(11, fy - 2, 2, 2); g.fillRect(15, fy - 2, 2, 2);
      g.fillRect(30, fy - 2, 2, 2); g.fillRect(35, fy - 2, 2, 2);

      // 3. Low crouched torso & glowing embers at chest
      pxPoly(g, [[14, fy - 18 + breathe], [34, fy - 20 + breathe], [42, fy - 11], [36, fy - 4], [16, fy - 4]], sc2);
      pxPoly(g, [[18, fy - 17 + breathe], [34, fy - 18 + breathe], [38, fy - 11], [20, fy - 10]], sc3);
      // Faintly pulsing molten chest embers
      g.fillStyle = mg1; g.fillRect(16, fy - 9, 12, 4);
      g.fillStyle = breathe ? mg3 : mg2; g.fillRect(18, fy - 8, 8, 2);

      // 4. Tightly folded bat wings resting cleanly along back (never exceeding y=6 or x=48)
      pxPoly(g, [[20, fy - 20 + breathe], [34, fy - 31 + breathe], [45, fy - 23 + breathe], [40, fy - 10], [22, fy - 12]], sc1);
      pxPoly(g, [[24, fy - 19 + breathe], [34, fy - 28 + breathe], [42, fy - 21 + breathe], [37, fy - 12]], mb1);
      pxLine(g, 22, fy - 18 + breathe, 34, fy - 30 + breathe, 2.5, sc3);
      pxLine(g, 34, fy - 30 + breathe, 44, fy - 22 + breathe, 2, sc4);

      // 5. Lowered, tucked-in head facing left (strictly inside x >= 5)
      const hx = 13, hy = fy - 16 + breathe;
      pxPoly(g, [[hx + 2, hy - 3], [hx + 10, hy - 11], [hx + 6, hy - 2]], hr1);
      pxPoly(g, [[hx - 7, hy - 1], [hx + 4, hy - 5], [hx + 9, hy + 1], [hx + 4, hy + 6], [hx - 6, hy + 5]], sc2);
      pxPoly(g, [[hx - 6, hy - 1], [hx + 3, hy - 4], [hx + 6, hy], [hx - 4, hy + 2]], sc3);
      g.fillStyle = sc0; g.fillRect(hx - 2, hy - 2, 4, 2);
      g.fillStyle = breathe ? mg3 : mg2; g.fillRect(hx - 1, hy - 2, 2, 1);
      // Faint ember at nostril/jaw
      if (breathe) { g.fillStyle = mg2; g.fillRect(hx - 7, hy + 2, 2, 2); }

      return applySelectiveOutline(c, '#2d161b', '#f5c469');
    }

    /* --- E. DEDICATED COMPACT CAGED OGRE (44x44) — ZERO CLIPPING --- */
    function renderCagedOgreFrame(phase) {
      const c = document.createElement('canvas');
      c.width = 44;
      c.height = 44;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;

      const breathe = Math.sin(phase * Math.PI * 2) > 0 ? 1 : 0;
      const sk0 = '#2c3a22', sk1 = '#455930', sk2 = '#647d41', sk3 = '#87a359';
      const st1 = '#56647a', st3 = '#c8d3e0';
      const lt0 = '#362116', lt1 = '#5c3824', lt2 = '#855336', fur = '#9c7853';

      const cx = 22;
      const fy = 42; // Feet & seated base strictly on cage floor plinth

      // 1. Seated legs & knees drawn up tightly inside cage
      pxPoly(g, [[cx - 14, fy - 1], [cx + 14, fy - 1], [cx + 15, fy - 15], [cx - 15, fy - 15]], sk1);
      pxPoly(g, [[cx - 13, fy - 14], [cx - 5, fy - 14], [cx - 6, fy - 3], [cx - 14, fy - 3]], sk2);
      pxPoly(g, [[cx + 5, fy - 14], [cx + 13, fy - 14], [cx + 14, fy - 3], [cx + 6, fy - 3]], sk2);
      g.fillStyle = lt1; g.fillRect(cx - 14, fy - 5, 9, 4); g.fillRect(cx + 5, fy - 5, 9, 4);
      // Ragged fur loincloth
      pxPoly(g, [[cx - 7, fy - 13], [cx + 7, fy - 13], [cx + 6, fy - 2], [cx - 6, fy - 2]], fur);

      // 2. Heavily hunched muscular torso (no war club)
      const ty = fy - 28 + breathe;
      pxPoly(g, [[cx - 13, ty + 4], [cx - 9, ty - 2], [cx + 9, ty - 2], [cx + 13, ty + 4], [cx + 11, fy - 12], [cx - 11, fy - 12]], sk2);
      pxPoly(g, [[cx - 9, ty + 2], [cx + 9, ty + 2], [cx + 8, ty + 10], [cx - 8, ty + 10]], sk3);
      // Leather pauldron on left shoulder
      pxPoly(g, [[cx - 15, ty + 1], [cx - 7, ty + 1], [cx - 7, ty + 8], [cx - 15, ty + 8]], lt1);
      g.fillStyle = lt2; g.fillRect(cx - 14, ty + 2, 6, 2);

      // 3. Arms resting inward over knees with steel bracers
      pxPoly(g, [[cx - 15, ty + 8], [cx - 9, ty + 8], [cx - 6, fy - 12], [cx - 12, fy - 12]], sk2);
      pxPoly(g, [[cx + 9, ty + 8], [cx + 15, ty + 8], [cx + 12, fy - 12], [cx + 6, fy - 12]], sk2);
      g.fillStyle = st1; g.fillRect(cx - 12, fy - 16, 6, 4); g.fillRect(cx + 6, fy - 16, 6, 4);
      g.fillStyle = st3; g.fillRect(cx - 10, fy - 15, 2, 2); g.fillRect(cx + 8, fy - 15, 2, 2);

      // 4. Lowered scowling head with topknot, beard & tusks
      const hy = ty - 3;
      g.fillStyle = '#1f1c24'; g.fillRect(cx - 3, hy - 8, 6, 4);
      pxPoly(g, [[cx - 6, hy - 5], [cx + 6, hy - 5], [cx + 7, hy + 4], [cx + 4, hy + 7], [cx - 4, hy + 7], [cx - 7, hy + 4]], sk2);
      g.fillStyle = '#262126'; g.fillRect(cx - 5, hy + 3, 10, 4);
      g.fillStyle = sk0; g.fillRect(cx - 5, hy - 2, 10, 2);
      g.fillStyle = '#fbbf24'; g.fillRect(cx - 3, hy - 1, 2, 1); g.fillRect(cx + 2, hy - 1, 2, 1);
      g.fillStyle = '#f5eedc'; g.fillRect(cx - 4, hy + 1, 2, 3); g.fillRect(cx + 2, hy + 1, 2, 3);

      return applySelectiveOutline(c, '#1c2618', '#a8bed4');
    }

    function bakeAllSprites() {
      SPRITES.castle.night = bakeCastleFortress(false);
      SPRITES.castle.dusk = bakeCastleFortress(true);

      for (let i = 0; i < 6; i++) {
        SPRITES.dragon.fly.push(renderDragonFrame(i / 6, 'fly'));
        SPRITES.dragon.fire.push(renderDragonFrame(i / 6, 'fire'));
      }
      SPRITES.dragon.inhale.push(renderDragonFrame(0.25, 'inhale'));
      SPRITES.dragon.roar.push(renderDragonFrame(0.6, 'roar'));
      for (let i = 0; i < 3; i++) SPRITES.dragon.net.push(renderDragonFrame(i / 3, 'net'));
      for (let i = 0; i < 2; i++) SPRITES.dragon.caged.push(renderCagedDragonFrame(i / 2));

      for (let i = 0; i < 4; i++) SPRITES.ogre.march.push(renderOgreFrame(i / 4, 'march'));
      SPRITES.ogre.idle.push(renderOgreFrame(0, 'idle'), renderOgreFrame(0.5, 'idle'));
      SPRITES.ogre.windup.push(renderOgreFrame(0, 'windup'));
      SPRITES.ogre.smash.push(renderOgreFrame(0, 'smash'));
      SPRITES.ogre.roar.push(renderOgreFrame(0, 'roar'));
      for (let i = 0; i < 3; i++) SPRITES.ogre.net.push(renderOgreFrame(i / 3, 'net'));
      for (let i = 0; i < 2; i++) SPRITES.ogre.caged.push(renderCagedOgreFrame(i / 2));
    }

    /* ============================================================================
       4. OFFSCREEN LAYER CACHING — COZY CINEMATIC HIGHLAND LAKESIDE DIORAMA
       ============================================================================ */
    const backdropCache = { night: null, dusk: null };
    const staticStars = Array.from({ length: 165 }, (_, i) => ({
      x: Math.floor(((i * 97 + 31) % WORLD_W)),
      y: Math.floor(((i * 53 + 17) % 225)),
      phase: (i * 0.73) % (Math.PI * 2),
      bright: i % 4 === 0
    }));

    function drawAlpineFir(g, tx, ty, h, isDusk) {
      const trunkH = Math.max(4, Math.round(h * 0.22));
      g.fillStyle = '#241a18';
      g.fillRect(tx - 1, ty - trunkH, 3, trunkH + 2);
      g.fillStyle = '#3b2b24';
      g.fillRect(tx, ty - trunkH, 1, trunkH);

      const c0 = isDusk ? '#1f2636' : '#101929';
      const c1 = isDusk ? '#2f3c4f' : '#18283d';
      const c2 = isDusk ? '#46586b' : '#263f59';
      const rim = isDusk ? '#e2a673' : '#6c8eb3';

      const tiers = 4;
      for (let tier = 0; tier < tiers; tier++) {
        const tierBase = ty - trunkH - Math.round((tier / tiers) * (h * 0.76));
        const tierH = Math.round(h * 0.34);
        const maxW = Math.max(3, Math.round((1 - tier * 0.2) * (h * 0.34)));
        for (let r = 0; r < tierH; r += 2) {
          const hw = Math.max(1, Math.round((1 - r / tierH) * maxW));
          const y = tierBase - r;
          g.fillStyle = c0; g.fillRect(tx - hw, y, hw * 2 + 1, 2);
          if (hw > 1) {
            g.fillStyle = c1; g.fillRect(tx - hw + 1, y, hw * 2 - 2, 2);
            g.fillStyle = c2; g.fillRect(tx - Math.round(hw * 0.4), y, Math.max(1, Math.round(hw * 0.9)), 1);
            g.fillStyle = rim; g.fillRect(tx - hw + 1, y, Math.max(1, Math.round(hw * 0.45)), 1);
          }
        }
      }
    }

    function drawWoodlandOak(g, tx, ty, r, isDusk) {
      // Ground shadow & sturdy curved trunk
      g.fillStyle = 'rgba(8, 12, 22, 0.42)';
      g.fillRect(tx - r + 2, ty - 1, r * 2 - 4, 4);
      g.fillStyle = '#291d19';
      g.fillRect(tx - 2, ty - Math.round(r * 0.95), 5, Math.round(r * 0.95) + 1);
      g.fillStyle = '#4a352b';
      g.fillRect(tx - 1, ty - Math.round(r * 0.9), 2, Math.round(r * 0.85));

      const c0 = isDusk ? '#263038' : '#13242b';
      const c1 = isDusk ? '#3c4c47' : '#1e383c';
      const c2 = isDusk ? '#5f7359' : '#2f5452';
      const c3 = isDusk ? '#999968' : '#4a766e';
      const rim = isDusk ? '#f0be7a' : '#8ab3ad';

      const blobs = [
        { ox: -Math.round(r * 0.45), oy: -Math.round(r * 0.95), rad: Math.round(r * 0.62) },
        { ox: Math.round(r * 0.45), oy: -Math.round(r * 0.9), rad: Math.round(r * 0.58) },
        { ox: 0, oy: -Math.round(r * 1.32), rad: Math.round(r * 0.72) },
        { ox: 0, oy: -Math.round(r * 0.88), rad: Math.round(r * 0.66) }
      ];

      blobs.forEach(b => {
        const cx = tx + b.ox, cy = ty + b.oy, rad = b.rad;
        for (let dy = -rad; dy <= rad; dy += 2) {
          const span = Math.floor(Math.sqrt(Math.max(0, rad * rad - dy * dy)));
          g.fillStyle = c0; g.fillRect(cx - span, cy + dy, span * 2, 2);
        }
      });
      blobs.forEach(b => {
        const cx = tx + b.ox - 1, cy = ty + b.oy - 2, rad = Math.max(2, b.rad - 2);
        for (let dy = -rad; dy <= rad; dy += 2) {
          const span = Math.floor(Math.sqrt(Math.max(0, rad * rad - dy * dy)));
          g.fillStyle = dy < -rad * 0.25 ? c2 : c1;
          g.fillRect(cx - span, cy + dy, span * 2, 2);
          if (dy < -rad * 0.45 && span > 2) {
            g.fillStyle = c3; g.fillRect(cx - span + 1, cy + dy, Math.max(2, Math.round(span * 1.1)), 2);
          }
          if (dy <= -rad + 2 && span > 2) {
            g.fillStyle = rim; g.fillRect(cx - span + 1, cy + dy, Math.max(2, Math.round(span * 0.8)), 1);
          }
        }
      });
    }

    function drawCozyCottage(g, cot, isDusk) {
      const { x, y } = cot;
      // Soft ground shadow
      g.fillStyle = 'rgba(8, 12, 22, 0.45)';
      g.fillRect(x - 16, y - 1, 32, 4);
      // Warm stone-and-timber walls
      g.fillStyle = '#252838'; g.fillRect(x - 14, y - 14, 28, 14);
      g.fillStyle = isDusk ? '#6b5e63' : '#444b5e'; g.fillRect(x - 13, y - 13, 26, 12);
      g.fillStyle = isDusk ? '#8c7a78' : '#5c667d'; g.fillRect(x - 13, y - 13, 14, 12);
      // Timber framing beams
      g.fillStyle = '#2e201b';
      g.fillRect(x - 13, y - 13, 2, 12);
      g.fillRect(x + 11, y - 13, 2, 12);
      g.fillRect(x - 13, y - 7, 26, 1);
      // Stone chimney
      g.fillStyle = '#364054'; g.fillRect(cot.chimneyX - 2, cot.chimneyY, 5, 11);
      g.fillStyle = '#64748b'; g.fillRect(cot.chimneyX - 2, cot.chimneyY, 2, 10);
      // Pitched cozy cottage roof
      const rDark = isDusk ? '#3b2c3b' : '#1e293b';
      const rMid = isDusk ? '#5e3d48' : '#2d3f59';
      const rLit = isDusk ? '#c48668' : '#647d9e';
      for (let ry = 0; ry < 11; ry++) {
        const hw = 17 - ry;
        g.fillStyle = rMid; g.fillRect(x - hw, y - 13 - ry, hw * 2, 1);
        g.fillStyle = rDark; g.fillRect(x + 2, y - 13 - ry, Math.max(1, hw - 2), 1);
        g.fillStyle = rLit; g.fillRect(x - hw, y - 13 - ry, 3, 1);
      }
      // Glowing honey-amber cottage windows + warm bounce light
      drawPixelSteppedGlow(g, x, y - 6, 16, 'rgba(251, 191, 36, 0.22)', 'rgba(245, 158, 11, 0.08)', null);
      g.fillStyle = '#92400e'; g.fillRect(x - 9, y - 10, 5, 5); g.fillRect(x + 4, y - 10, 5, 5);
      g.fillStyle = '#fbbf24'; g.fillRect(x - 8, y - 9, 3, 3); g.fillRect(x + 5, y - 9, 3, 3);
      g.fillStyle = '#fef3c7'; g.fillRect(x - 8, y - 9, 2, 2); g.fillRect(x + 5, y - 9, 2, 2);
      // Wooden arched door
      g.fillStyle = '#3b2419'; g.fillRect(x - 2, y - 7, 4, 7);
    }

    function drawStoneBridge(g, bx, by, isDusk) {
      // Cozy arched stone bridge spanning the gentle lakeside inlet
      const s0 = '#1d2433';
      const s1 = '#384459';
      const s2 = '#5b6a82';
      const s3 = isDusk ? '#cfa982' : '#94a7bf';

      // Bridge stone body & arch cutout
      g.fillStyle = s0; g.fillRect(bx - 30, by - 8, 60, 14);
      g.fillStyle = s1; g.fillRect(bx - 29, by - 7, 58, 12);
      g.fillStyle = s2; g.fillRect(bx - 28, by - 7, 56, 5);
      g.fillStyle = s3; g.fillRect(bx - 28, by - 7, 56, 2);
      // Parapet posts
      [-26, -12, 10, 24].forEach(pxOff => {
        g.fillStyle = s0; g.fillRect(bx + pxOff, by - 12, 5, 6);
        g.fillStyle = s2; g.fillRect(bx + pxOff + 1, by - 11, 3, 5);
        g.fillStyle = s3; g.fillRect(bx + pxOff + 1, by - 11, 2, 1);
      });
      // Arched water opening beneath bridge
      const waterCol = isDusk ? '#262b47' : '#0f1d36';
      for (let ax = -14; ax <= 14; ax++) {
        const archH = Math.floor(Math.sqrt(Math.max(0, 196 - ax * ax)) * 0.55);
        g.fillStyle = waterCol;
        g.fillRect(bx + ax, by + 6 - archH, 1, archH + 2);
      }
      // Keystone accent
      g.fillStyle = s3; g.fillRect(bx - 2, by - 4, 4, 2);
    }

    function drawWoodenPier(g, px, py, isDusk) {
      const w0 = '#291b14';
      const w1 = '#543828';
      const w2 = isDusk ? '#9e6c4b' : '#7a543c';
      // Pilings dipping into the calm lake
      [px - 20, px - 6, px + 8, px + 22].forEach(sx => {
        g.fillStyle = w0; g.fillRect(sx, py - 2, 3, 18);
        g.fillStyle = w1; g.fillRect(sx, py - 2, 2, 14);
      });
      // Deck planks
      g.fillStyle = w0; g.fillRect(px - 24, py - 3, 52, 6);
      g.fillStyle = w1; g.fillRect(px - 23, py - 2, 50, 4);
      g.fillStyle = w2; g.fillRect(px - 23, py - 2, 50, 1);
      // Cozy moored wooden rowboat beside pier
      const bx = px + 34, by = py + 8;
      pxPoly(g, [[bx - 10, by], [bx + 10, by], [bx + 7, by + 4], [bx - 7, by + 4]], w1);
      g.fillStyle = w2; g.fillRect(bx - 8, by, 16, 1);
      g.fillStyle = w0; g.fillRect(bx - 4, by + 1, 8, 1);
    }

    function drawWindingPath(g, pts, isDusk) {
      const border = isDusk ? '#2b2838' : '#141c2c';
      const stone = isDusk ? '#6b6470' : '#3a465c';
      const hi = isDusk ? '#b89b84' : '#647691';
      for (let i = 0; i < pts.length - 1; i++) {
        pxLine(g, pts[i][0], pts[i][1] + 1, pts[i + 1][0], pts[i + 1][1] + 1, 10, border);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        pxLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 6, stone);
      }
      // Subtle cobblestone highlight dabs along the path
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
        const steps = Math.max(3, Math.floor(Math.hypot(x2 - x1, y2 - y1) / 14));
        for (let s = 1; s < steps; s++) {
          const p = s / steps;
          const cx = Math.round(x1 + (x2 - x1) * p);
          const cy = Math.round(y1 + (y2 - y1) * p);
          g.fillStyle = hi;
          g.fillRect(cx - 2, cy - 1, 4, 1);
        }
      }
    }

    function bakeBackdrop(themeName) {
      const c = document.createElement('canvas');
      c.width = WORLD_W;
      c.height = WORLD_H;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      const isDusk = themeName === 'dusk';

      // 1. STRICTLY CLOUDLESS COZY PIXEL-BANDED SKY
      const bands = isDusk
        ? ['#1b1c38', '#29274d', '#3e3561', '#5c466e', '#825872', '#b0706c', '#d6906d', '#ebb178', '#f5ce8e']
        : ['#0a1021', '#0e162e', '#131f3d', '#18284d', '#1f335e', '#263e6e', '#2e497d', '#38558a'];
      const bandH = Math.ceil(326 / bands.length);
      bands.forEach((col, i) => {
        g.fillStyle = col;
        g.fillRect(0, i * bandH, WORLD_W, bandH);
      });

      // 2. CELESTIAL KEY LIGHT — CRATERED FULL MOON (NIGHT) OR GOLDEN SETTING SUN (DUSK)
      const cxLight = isDusk ? 520 : 246;
      const cyLight = isDusk ? 216 : 92;
      if (isDusk) {
        drawPixelSteppedGlow(
          g, cxLight, cyLight, 76,
          'rgba(255, 224, 158, 0.34)',
          'rgba(245, 168, 108, 0.18)',
          'rgba(224, 128, 96, 0.08)'
        );
        for (let dy = -26; dy <= 26; dy++) {
          const span = Math.floor(Math.sqrt(676 - dy * dy));
          g.fillStyle = dy < 4 ? '#fff4cc' : '#fcd28d';
          g.fillRect(cxLight - span, cyLight + dy, span * 2, 1);
        }
      } else {
        drawPixelSteppedGlow(
          g, cxLight, cyLight, 56,
          'rgba(204, 224, 250, 0.24)',
          'rgba(148, 184, 232, 0.12)',
          'rgba(120, 158, 214, 0.05)'
        );
        for (let dy = -21; dy <= 21; dy++) {
          const span = Math.floor(Math.sqrt(441 - dy * dy));
          g.fillStyle = '#d4dfec';
          g.fillRect(cxLight - span, cyLight + dy, span * 2, 1);
          g.fillStyle = '#f5f8fc';
          g.fillRect(cxLight - span + 2, cyLight + dy, Math.max(0, span * 2 - 7), 1);
        }
        g.fillStyle = '#9aaabf';
        g.fillRect(cxLight - 10, cyLight - 6, 7, 5);
        g.fillRect(cxLight + 2, cyLight + 3, 8, 6);
        g.fillRect(cxLight - 4, cyLight + 9, 5, 4);
        g.fillStyle = '#b8c6d8';
        g.fillRect(cxLight - 9, cyLight - 5, 5, 3);
        g.fillRect(cxLight + 3, cyLight + 4, 6, 4);
      }

      // 3. SCENIC LAYERED ALPINE MOUNTAIN RIDGES (FRAMING THE VALLEY PASS)
      const drawScenicRidge = (pts, cDark, cMid, cRim) => {
        g.fillStyle = cDark;
        g.beginPath();
        g.moveTo(0, WORLD_H);
        pts.forEach(([px, py]) => g.lineTo(px, py));
        g.lineTo(WORLD_W, WORLD_H);
        g.closePath();
        g.fill();
        // Faceted lit slopes on key-light side
        for (let i = 0; i < pts.length - 1; i++) {
          const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
          if (y2 < y1) {
            pxPoly(g, [[x1, y1], [x2, y2], [x2 + 12, y2 + 26], [x1 + 10, y1 + 16]], cMid);
            pxLine(g, x1, y1, x2, y2, 2, cRim);
          }
        }
      };

      // Far majestic range with gentle central saddle
      drawScenicRidge(
        [[0, 250], [95, 198], [190, 224], [305, 174], [415, 218], [520, 248], [640, 206], [760, 178], [890, 212], [985, 186], [1040, 224]],
        isDusk ? '#4a3d5e' : '#141f38',
        isDusk ? '#685270' : '#1e2f52',
        isDusk ? '#c28b78' : '#3a5480'
      );
      // Mid wooded mountain shoulders
      drawScenicRidge(
        [[0, 294], [130, 260], [260, 286], [390, 256], [530, 292], [680, 262], [820, 250], [950, 274], [1040, 264]],
        isDusk ? '#34334f' : '#172540',
        isDusk ? '#4c4663' : '#23385c',
        isDusk ? '#a67b72' : '#405d87'
      );

      // 4. RESTRAINED BAYER MIST BAND ALONG THE DISTANT VALLEY FLOOR
      g.fillStyle = isDusk ? 'rgba(240, 190, 134, 0.16)' : 'rgba(156, 190, 235, 0.14)';
      for (let y = 266; y < 312; y += 2) {
        const density = (y - 266) / 46;
        for (let x = 0; x < WORLD_W; x += 4) {
          if (((x >> 2) + (y >> 1)) % 2 === 0 && (density > 0.38 || ((x >> 3) % 2 === 0))) {
            g.fillRect(x, y, 2, 2);
          }
        }
      }

      // 5. NATURAL ROLLING TERRACED HIGHLAND HILLS & CLIFF SHELVES
      // Upper highland meadow slope (hosting prod-ssh-01 & bastion-kict-03)
      pxPoly(
        g,
        [[0, 344], [140, 326], [280, 316], [420, 304], [555, 328], [720, 322], [860, 312], [1040, 326], [1040, 500], [0, 500]],
        isDusk ? '#2e3b3f' : '#152533'
      );
      // Soft lit grassy hill crests
      pxPoly(
        g,
        [[0, 344], [140, 326], [280, 316], [420, 304], [555, 328], [720, 322], [860, 312], [1040, 326], [1040, 344], [860, 332], [720, 342], [555, 346], [420, 326], [280, 336], [140, 346], [0, 362]],
        isDusk ? '#465752' : '#213a47'
      );

      // Rocky escarpment shelves under elevated castles (prod-ssh-01 & bastion-kict-03)
      [
        { cx: 410, cy: 332, w: 122 },
        { cx: 856, cy: 348, w: 118 }
      ].forEach(shelf => {
        pxPoly(g, [
          [shelf.cx - shelf.w, shelf.cy + 14], [shelf.cx - shelf.w + 18, shelf.cy - 10],
          [shelf.cx + shelf.w - 18, shelf.cy - 10], [shelf.cx + shelf.w, shelf.cy + 16]
        ], '#1c2433');
        pxPoly(g, [
          [shelf.cx - shelf.w + 16, shelf.cy - 8], [shelf.cx + shelf.w - 16, shelf.cy - 8],
          [shelf.cx + shelf.w - 22, shelf.cy + 6], [shelf.cx - shelf.w + 22, shelf.cy + 6]
        ], '#2f3b4f');
      });

      // Lower lakeside rolling terrace (hosting web-edge-04 & db-gateway-02)
      pxPoly(
        g,
        [[0, 404], [150, 396], [295, 424], [430, 444], [595, 412], [730, 422], [875, 448], [1040, 426], [1040, 502], [0, 502]],
        isDusk ? '#243238' : '#11202e'
      );
      pxPoly(
        g,
        [[0, 404], [150, 396], [295, 424], [430, 444], [595, 412], [730, 422], [875, 448], [1040, 426], [1040, 440], [875, 460], [730, 436], [595, 428], [430, 456], [295, 438], [150, 410], [0, 418]],
        isDusk ? '#3c4f4d' : '#1c3342'
      );

      // Gentle river inlet meandering down from the central valley under the stone bridge into the lake
      pxPoly(
        g,
        [[462, 492], [486, 458], [504, 432], [522, 434], [508, 462], [496, 492]],
        isDusk ? '#262d4a' : '#0f1e38'
      );

      // 6. TRANQUIL REFLECTIVE ALPINE LAKE (BOTTOM SHORELINE)
      // Organic curved shoreline bank
      pxPoly(
        g,
        [[0, 474], [120, 480], [270, 476], [420, 488], [560, 482], [720, 476], [860, 486], [1040, 478], [1040, WORLD_H], [0, WORLD_H]],
        isDusk ? '#282d4a' : '#0f1e38'
      );
      const wBands = isDusk
        ? ['#282e4d', '#222845', '#1c213b', '#161b30', '#111526']
        : ['#112240', '#0e1d36', '#0b172c', '#081224', '#060d1a'];
      wBands.forEach((col, i) => {
        g.fillStyle = col;
        g.fillRect(0, 488 + i * 20, WORLD_W, 20);
      });
      // Soft moonlight/sunset shoreline foam rim
      pxLine(g, 0, 474, 120, 480, 2, isDusk ? '#8c7a82' : '#2e4870');
      pxLine(g, 120, 480, 270, 476, 2, isDusk ? '#8c7a82' : '#2e4870');
      pxLine(g, 270, 476, 420, 488, 2, isDusk ? '#8c7a82' : '#2e4870');
      pxLine(g, 420, 488, 560, 482, 2, isDusk ? '#8c7a82' : '#2e4870');
      pxLine(g, 560, 482, 720, 476, 2, isDusk ? '#8c7a82' : '#2e4870');
      pxLine(g, 720, 476, 860, 486, 2, isDusk ? '#8c7a82' : '#2e4870');
      pxLine(g, 860, 486, 1040, 478, 2, isDusk ? '#8c7a82' : '#2e4870');

      // 7. CONTINUOUS WINDING COBBLESTONE ROADS & ARCHED STONE BRIDGE
      // Western harbor road -> web-edge-04 -> Cottage 2 -> db-gateway-02 across stone bridge
      drawWindingPath(g, [[12, 452], [96, 422], [186, 444], [306, 456], [428, 464], [488, 458], [546, 438]], isDusk);
      // Highland trail up to prod-ssh-01
      drawWindingPath(g, [[196, 432], [254, 372], [302, 344], [344, 326]], isDusk);
      // Eastern ridge road from db-gateway-02 up to bastion-kict-03 and eastern cove
      drawWindingPath(g, [[648, 446], [716, 408], [754, 368], [790, 342]], isDusk);
      drawWindingPath(g, [[716, 408], [776, 444], [824, 472]], isDusk);

      // Arched stone bridge over the gentle valley stream
      drawStoneBridge(g, 492, 458, isDusk);

      // 8. DELIBERATE BACKGROUND FOREST GROVES (BEHIND CASTLES FOR CINEMATIC DEPTH)
      const backFirs = [
        // Far West ridge grove
        [18, 364, 34], [34, 352, 40], [52, 360, 32], [68, 346, 38],
        // Saddle grove between web-edge-04 & prod-ssh-01
        [224, 324, 32], [240, 316, 38], [256, 322, 30], [272, 314, 36], [298, 318, 34], [312, 312, 30],
        // Central highland crest behind prod-ssh-01 & valley
        [520, 318, 36], [538, 312, 42], [556, 320, 32], [574, 316, 38], [594, 324, 30],
        // Eastern saddle framing bastion-kict-03
        [692, 324, 34], [710, 316, 40], [728, 322, 32], [746, 318, 36], [760, 326, 28],
        // Far East coastal bluff
        [966, 332, 38], [984, 324, 44], [1004, 336, 36], [1022, 328, 40]
      ];
      backFirs.forEach(([tx, ty, h]) => drawAlpineFir(g, tx, ty, h, isDusk));

      // 9. CASTLE FORTRESSES ARE DRAWN PER-FRAME IN THE DEPTH-SORTED LOOP (supports per-castle hit shake)

      // 10. COZY HILLSIDE COTTAGES, WOODLAND OAK CLUSTERS & LAKESIDE PIERS
      COZY_COTTAGES.forEach(cot => drawCozyCottage(g, cot, isDusk));

      const curatedOaks = [
        // Framing left edge & west trail
        [36, 430, 15], [64, 412, 13],
        // Cozy nook beside Cottage 1 & Cottage 2
        [258, 342, 12], [354, 448, 14], [374, 456, 11],
        // Meadow grove beside the arched stone bridge
        [434, 438, 14], [454, 446, 11], [526, 462, 12],
        // Eastern cove grove near Cottage 3 & bluff
        [746, 444, 13], [812, 448, 14], [978, 432, 16], [1006, 444, 14]
      ];
      curatedOaks.forEach(([tx, ty, r]) => drawWoodlandOak(g, tx, ty, r, isDusk));

      // Foreground alpine fir accents on extreme edges (cinematic framing)
      [[14, 466, 36], [1024, 468, 38], [948, 452, 28]].forEach(([tx, ty, h]) => drawAlpineFir(g, tx, ty, h, isDusk));

      // Cozy wooden piers & moored rowboats on the tranquil lake
      drawWoodenPier(g, 112, 480, isDusk);
      drawWoodenPier(g, 824, 476, isDusk);

      // 11. WARM WROUGHT-IRON TRAIL & PIER LANTERNS WITH STEPPED AMBER LIGHT POOLS
      COZY_LANTERNS.forEach(l => {
        drawPixelSteppedGlow(
          g, l.x, l.y - 10, 20,
          'rgba(254, 240, 138, 0.24)',
          'rgba(245, 158, 11, 0.12)',
          'rgba(217, 119, 6, 0.04)'
        );
        g.fillStyle = '#181e2b'; g.fillRect(l.x, l.y - 10, 2, 11);
        g.fillStyle = '#334155'; g.fillRect(l.x - 1, l.y - 12, 4, 2);
        g.fillStyle = '#f59e0b'; g.fillRect(l.x - 1, l.y - 10, 4, 3);
        g.fillStyle = '#fef3c7'; g.fillRect(l.x, l.y - 10, 2, 2);
      });

      return c;
    }

    /* ============================================================================
       5. UNIFORM PIXEL FRAMEBUFFER (1040x585) + COVER-CLAMPED CAMERA
       ============================================================================ */
    const worldCanvas = document.createElement('canvas');
    worldCanvas.width = WORLD_W;
    worldCanvas.height = WORLD_H;
    const wctx = worldCanvas.getContext('2d');
    wctx.imageSmoothingEnabled = false;

    const sharpCanvas = document.createElement('canvas');
    sharpCanvas.width = WORLD_W * 3;
    sharpCanvas.height = WORLD_H * 3;
    const sctx = sharpCanvas.getContext('2d');
    sctx.imageSmoothingEnabled = false;

    
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const cam = {
      x: WORLD_W * 0.5,
      y: WORLD_H * 0.5,
      zoom: 1.0,
      targetX: WORLD_W * 0.5,
      targetY: WORLD_H * 0.5,
      targetZoom: 1.0,
      vx: 0, vy: 0,
      dragging: false,
      dragStartX: 0, dragStartY: 0,
      camStartX: 0, camStartY: 0,
      lastClientX: 0, lastClientY: 0
    };

    let dpr = Math.min(2, window.devicePixelRatio || 1);
    let viewW = window.innerWidth;
    let viewH = window.innerHeight;
    let baseCoverScale = 1;

    function syncViewport() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      viewW = window.innerWidth;
      viewH = window.innerHeight;
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      baseCoverScale = Math.max(viewW / WORLD_W, viewH / WORLD_H);
      clampCamera();
    }
    

    function clampCamera() {
      cam.targetZoom = Math.max(1.0, Math.min(2.2, cam.targetZoom));
      const effScale = baseCoverScale * cam.targetZoom;
      const halfVisW = (viewW * 0.5) / effScale;
      const halfVisH = (viewH * 0.5) / effScale;
      const minX = halfVisW;
      const maxX = WORLD_W - halfVisW;
      const minY = halfVisH;
      const maxY = WORLD_H - halfVisH;
      cam.targetX = minX < maxX ? Math.max(minX - 80, Math.min(maxX + 130, cam.targetX)) : WORLD_W * 0.5;
      cam.targetY = minY < maxY ? Math.max(minY, Math.min(maxY, cam.targetY)) : WORLD_H * 0.5;
    }

    function resetCamera() {
      cam.targetX = WORLD_W * 0.5;
      cam.targetY = WORLD_H * 0.5;
      cam.targetZoom = 1.0;
      cam.vx = 0; cam.vy = 0;
      clampCamera();
    }

    function focusCameraOnWorld(wx, wy, zoom = 1.32, accountForPanel = true) {
      const effScale = baseCoverScale * zoom;
      const panelShift = accountForPanel && viewW >= 900 ? Math.min(220, viewW * 0.23) / effScale : 0;
      cam.targetX = wx + panelShift;
      cam.targetY = wy - 14;
      cam.targetZoom = zoom;
      clampCamera();
    }

    function worldToScreen(wx, wy) {
      const effScale = baseCoverScale * cam.zoom;
      return {
        x: (wx - cam.x) * effScale + viewW * 0.5,
        y: (wy - cam.y) * effScale + viewH * 0.5
      };
    }

    function screenToWorld(sx, sy) {
      const effScale = baseCoverScale * cam.zoom;
      return {
        x: (sx - viewW * 0.5) / effScale + cam.x,
        y: (sy - viewH * 0.5) / effScale + cam.y
      };
    }

    /* ============================================================================
       6. ENTITY VISUAL STATES, PIXEL PARTICLES & LOCKED 60 FPS RENDER LOOP
       ============================================================================ */
    const visualStates = {};
    const particles = [];
    const embers = [];
    const chimneySmoke = [];
    const castleFlash = {};
    const castleShake = {};
    function hitCastle(id, amount) {
      if (!state.motionPaused && id) castleShake[id] = Math.max(castleShake[id] || 0, amount);
    }
    let frameTick = 0;
    let lastFrameTs = 0;

    // Gentle warm fireflies drifting across oak groves, bridge & lakeshore
    const fireflies = Array.from({ length: 28 }, (_, i) => {
      const anchors = [
        [56, 422], [116, 466], [268, 344], [344, 444],
        [452, 448], [520, 458], [760, 434], [834, 466], [984, 434]
      ];
      const anchor = anchors[i % anchors.length];
      return {
        bx: anchor[0] + ((i * 23) % 38) - 19,
        by: anchor[1] + ((i * 17) % 24) - 12,
        phase: i * 0.9,
        speed: 0.015 + (i % 5) * 0.004,
        radiusX: 10 + (i % 4) * 4,
        radiusY: 5 + (i % 3) * 3
      };
    });

    function computeGroundedSlot(castle, slotIndex, isCaged) {
      const base = isCaged ? castle.reviewPad : castle.courtyardPad;
      const stepX = 84;
      const stepY = 66;
      const dir = base.x > 740 ? -1 : 1;
      const col = slotIndex % 3;
      const row = Math.floor(slotIndex / 3);
      return {
        x: Math.max(48, Math.min(WORLD_W - 48, base.x + dir * col * stepX)),
        y: Math.max(120, Math.min(WORLD_H - 24, base.y + row * stepY)),
      };
    }

    function computeGateSlot(castle, uncontainedIdx) {
      return {
        x: Math.max(46, castle.gateSpot.x - uncontainedIdx * 36),
        y: Math.min(WORLD_H - 24, castle.gateSpot.y + (uncontainedIdx % 2) * 16),
      };
    }

    function getEntitySlotOffset(c) {
      const sameEndpoint = cases.filter(x => x.endpoint === c.endpoint && x.status !== STATUS.RESOLVED);
      const sameType = sameEndpoint.filter(x => x.status === STATUS.NEW && x.attackerType === c.attackerType);
      const grounded = sameEndpoint.filter(x => x.status !== STATUS.NEW);
      return {
        idx: Math.max(0, sameType.findIndex(x => x.id === c.id)),
        allIdx: Math.max(0, sameEndpoint.findIndex(x => x.id === c.id)),
        groundedIdx: Math.max(0, grounded.findIndex(x => x.id === c.id)),
      };
    }

    function initVisualState(c, arrivalMode = false) {
      const castle = CASTLES.find(cs => cs.id === c.endpoint);
      if (!castle) return;
      const { idx, groundedIdx } = getEntitySlotOffset(c);
      const isGrounded = c.status !== STATUS.NEW;
      const isCaged = c.status === STATUS.REVIEW || c.status === STATUS.REVISION || c.status === STATUS.APPROVED;
      const slot = computeGroundedSlot(castle, groundedIdx, isCaged);
      const padX = slot.x;
      const padY = slot.y;

      let startX = padX, startY = padY;
      if (!isGrounded) {
        if (c.attackerType === 'dragon') {
          startX = castle.orbitCenter.x + castle.orbitRx;
          startY = castle.orbitCenter.y;
        } else {
          const gate = computeGateSlot(castle, idx);
          startX = arrivalMode ? castle.approachStart.x : gate.x;
          startY = arrivalMode ? castle.approachStart.y : gate.y;
        }
      }

      visualStates[c.id] = {
        x: startX, y: startY,
        hitX: startX, hitY: startY, hitR: 34,
        scale: 1,
        orbitAngle: idx * 2.1 + Math.random() * 0.7,
        behindTower: false,
        facing: -1,
        arriving: arrivalMode,
        arriveT: 0,
        animFrame: 0,
        attackPhase: 'idle', // idle | windup | smash | roar (ogre) or fly | inhale | fire | roar (dragon)
        phaseTimer: 40 + Math.floor(Math.random() * 50),
        netProjectile: null,
        netFlash: 0,
        falling: false, fallT: 0, fallStartX: 0, fallStartY: 0,
        padX, padY,
        cageDrop: isCaged ? 1 : 0,
        cageDropping: false,
        rattleTimer: 0,
        evolving: false,
        evolveT: 0,
        evolveBurst: false,
        evolveStartX: startX,
        evolveStartY: startY,
        dissolving: false, dissolveT: 0
      };
    }
    cases.forEach(c => initVisualState(c, false));

    function spawnParticles(x, y, count, colors, speed = 2.0, upward = false, gravity = 0.045) {
      if (state.motionPaused) return;
      for (let i = 0; i < count; i++) {
        const angle = upward ? (-Math.PI / 2 + (Math.random() - 0.5) * 1.4) : (Math.random() * Math.PI * 2);
        const spd = (0.35 + Math.random() * 0.9) * speed;
        particles.push({
          x, y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - (upward ? 0.6 : 0.2),
          g: gravity,
          life: 1,
          decay: 0.018 + Math.random() * 0.022,
          size: Math.random() > 0.6 ? 3 : 2,
          color: colors[Math.floor(Math.random() * colors.length)]
        });
      }
    }

    function drawCastleDynamicOverlays(castle, castleCases, t) {
      const { x, y } = castle;
      const hasUncontained = castleCases.some(c => c.status === STATUS.NEW);
      const hasCrit = castleCases.some(c => c.severity === 'CRITICAL');
      const hasAny = castleCases.length > 0;

      // 4-frame animated crimson flags/pennants with secondary cloth wave physics
      const flagCol = hasAny ? (hasCrit ? '#dc2626' : '#d97706') : '#991b1b';
      const flagHi = hasAny ? (hasCrit ? '#f87171' : '#fbbf24') : '#dc2626';
      const waveIdx = Math.floor(t * (hasUncontained ? 0.22 : 0.09)) % 4;
      const waveY = [0, -1, 0, 1][waveIdx];
      [[x, y - 140], [x - 35, y - 104], [x + 41, y - 104]].forEach(([fx, fy], idx) => {
        wctx.fillStyle = '#98a5b5'; wctx.fillRect(fx, fy, 1, 14);
        wctx.fillStyle = flagCol;
        wctx.fillRect(fx + 1, fy, 7, 4);
        wctx.fillRect(fx + 8, fy + (idx === 1 ? -waveY : waveY), 5, 3);
        wctx.fillStyle = flagHi;
        wctx.fillRect(fx + 2, fy, 5, 1);
      });

      // Rooftop fire braziers & wall torches casting warm stepped pixel bounce light
      const flicker = Math.sin(t * 0.28 + x * 0.1) > 0 ? 1 : 0;
      [[x - 36, y - 78], [x + 40, y - 78], [x - 24, y - 20], [x + 24, y - 20]].forEach(([bx, by], idx) => {
        const rad = idx < 2 ? 18 + flicker * 2 : 14 + flicker;
        drawPixelSteppedGlow(
          wctx, bx, by - 3, rad,
          'rgba(245, 158, 11, 0.22)',
          'rgba(234, 88, 12, 0.10)',
          null
        );
        wctx.fillStyle = '#ea580c'; wctx.fillRect(bx - 2, by - 5 - flicker, 5, 5 + flicker);
        wctx.fillStyle = '#f59e0b'; wctx.fillRect(bx - 1, by - 4 - flicker, 3, 4);
        wctx.fillStyle = '#fef08a'; wctx.fillRect(bx, by - 3, 1, 2);
      });

      // Active siege flames, crimson warning beacon & rising embers
      if (hasUncontained) {
        const pulse = (Math.sin(t * 0.16) + 1) * 0.5;
        drawPixelSteppedGlow(
          wctx, x, y - 52, Math.round(34 + pulse * 10),
          hasCrit ? 'rgba(225, 29, 72, 0.22)' : 'rgba(217, 119, 6, 0.20)',
          hasCrit ? 'rgba(225, 29, 72, 0.08)' : 'rgba(217, 119, 6, 0.08)',
          null
        );
        if (!state.motionPaused && t % 5 === 0 && embers.length < 90) {
          embers.push({
            x: x + (Math.random() - 0.5) * 68,
            y: y - 26 - Math.random() * 28,
            vx: (Math.random() - 0.5) * 0.45,
            vy: -0.55 - Math.random() * 0.65,
            life: 1,
            decay: 0.015 + Math.random() * 0.015
          });
        }
      }

      // Holographic cyan watchtower scan rings during AI Playbook investigation
      const aiCase = castleCases.find(c => c.id === state.aiRunningForCase);
      if (aiCase) {
        const scanR = 20 + ((t * 1.4) % 52);
        drawPixelSteppedGlow(
          wctx, castle.towerSpot.x, castle.towerSpot.y, Math.round(scanR),
          'rgba(56, 189, 248, 0.22)',
          'rgba(14, 165, 233, 0.10)',
          null
        );
        wctx.fillStyle = '#7dd3fc';
        wctx.fillRect(castle.towerSpot.x - 2, castle.towerSpot.y - 2, 4, 4);
      }

      // Soft emerald restoration flash when a case is closed & resolved
      if (castleFlash[castle.id] > 0) {
        const alpha = castleFlash[castle.id];
        drawPixelSteppedGlow(
          wctx, x, y - 48, 56,
          `rgba(16, 185, 129, ${(alpha * 0.34).toFixed(2)})`,
          `rgba(52, 211, 153, ${(alpha * 0.14).toFixed(2)})`,
          null
        );
        if (!state.motionPaused) castleFlash[castle.id] = Math.max(0, castleFlash[castle.id] - 0.025);
      }
    }

    function drawFireBreathVFX(sx, sy, tx, ty) {
      const steps = 11;
      for (let i = 0; i <= steps; i++) {
        const p = i / steps;
        const wobble = Math.sin(frameTick * 0.45 + i * 0.9) * (2 + p * 5);
        const px = Math.round(sx + (tx - sx) * p + wobble);
        const py = Math.round(sy + (ty - sy) * p + wobble * 0.4);
        const rad = Math.round(4 + p * 11);
        drawPixelSteppedGlow(
          wctx, px, py, rad + 4,
          'rgba(255, 248, 196, 0.35)',
          'rgba(242, 168, 51, 0.25)',
          'rgba(234, 88, 12, 0.14)'
        );
        wctx.fillStyle = p < 0.35 ? '#fff8c4' : (p < 0.72 ? '#f2a833' : '#ea580c');
        wctx.fillRect(px - Math.round(rad * 0.5), py - Math.round(rad * 0.5), rad, rad);
      }
    }

    function drawCaptureNet(cx, floorY, w = 66, h = 44) {
      const ix = Math.round(cx);
      const left = ix - Math.round(w * 0.5);
      const top = Math.round(floorY - h);

      // Woven weighted iron-rope mesh draped squarely over the crouched attacker
      wctx.strokeStyle = '#98a5b5';
      wctx.lineWidth = 1;
      for (let x = 0; x <= w; x += 8) {
        pxLine(wctx, left + x, top, left + Math.max(0, x - 6), top + h, 1, '#98a5b5');
        pxLine(wctx, left + x, top, left + Math.min(w, x + 6), top + h, 1, '#64748b');
      }
      for (let y = 0; y <= h; y += 8) {
        pxLine(wctx, left, top + y, left + w, top + y, 1, '#cbd5e1');
      }
      // Outer rope rim frame so silhouette stays crisp
      wctx.fillStyle = '#475569';
      wctx.fillRect(left, top, w, 2);
      wctx.fillRect(left, top + h - 2, w, 2);
      // Heavy steel anchor weights pinning net corners to courtyard stone
      [[left - 2, top + h - 3], [left + w - 2, top + h - 3], [left + 2, top - 1], [left + w - 6, top - 1]].forEach(([ax, ay]) => {
        wctx.fillStyle = '#181e2b'; wctx.fillRect(ax - 1, ay - 1, 6, 5);
        wctx.fillStyle = '#cbd5e1'; wctx.fillRect(ax, ay, 4, 3);
      });
    }

    function drawIronCageBack(cx, floorY) {
      const cageW = 76;
      const cageH = 60;
      const left = Math.round(cx - cageW * 0.5);
      const top = Math.round(floorY - cageH);

      // Dark recessed interior shadow backdrop
      wctx.fillStyle = 'rgba(10, 15, 28, 0.72)';
      wctx.fillRect(left + 3, top + 5, cageW - 6, cageH - 10);

      // Darker slate back vertical iron bars
      wctx.fillStyle = '#263042';
      for (let bx = left + 9; bx <= left + cageW - 9; bx += 11) {
        wctx.fillRect(bx, top + 5, 2, cageH - 11);
      }

      // Heavy forged iron base floor plinth (76x6)
      wctx.fillStyle = '#181e2b'; wctx.fillRect(left, floorY - 6, cageW, 6);
      wctx.fillStyle = '#475569'; wctx.fillRect(left + 1, floorY - 5, cageW - 2, 3);
      wctx.fillStyle = '#748296'; wctx.fillRect(left + 2, floorY - 5, cageW - 4, 1);
    }

    function drawIronCageFront(cx, floorY, isRevision, isApproved) {
      const cageW = 76;
      const cageH = 60;
      const left = Math.round(cx - cageW * 0.5);
      const top = Math.round(floorY - cageH);

      // Hoist shackle ring at top center
      wctx.fillStyle = '#181e2b'; wctx.fillRect(cx - 4, top - 6, 8, 6);
      wctx.fillStyle = '#98a5b5'; wctx.fillRect(cx - 3, top - 5, 6, 4);
      wctx.fillStyle = '#0b1222'; wctx.fillRect(cx - 1, top - 4, 2, 2);

      // Revision pulsing chevron indicator above cage
      if (isRevision) {
        const pulse = Math.sin(frameTick * 0.18) > 0;
        drawPixelSteppedGlow(wctx, cx, top - 12, 14, 'rgba(245, 158, 11, 0.28)', null, null);
        wctx.fillStyle = pulse ? '#fde047' : '#f59e0b';
        wctx.fillRect(cx - 4, top - 15, 2, 2);
        wctx.fillRect(cx + 2, top - 15, 2, 2);
        wctx.fillRect(cx - 2, top - 13, 4, 2);
        wctx.fillRect(cx - 1, top - 11, 2, 2);
      }

      // Lighter specular steel front vertical bars with top-left rim highlights
      for (let bx = left + 4; bx <= left + cageW - 6; bx += 9) {
        wctx.fillStyle = '#181e2b'; wctx.fillRect(bx - 1, top + 5, 4, cageH - 11);
        wctx.fillStyle = '#64748b'; wctx.fillRect(bx, top + 5, 2, cageH - 11);
        wctx.fillStyle = '#cbd5e1'; wctx.fillRect(bx, top + 5, 1, cageH - 11);
      }

      // Forged top iron cornice
      wctx.fillStyle = '#181e2b'; wctx.fillRect(left - 1, top, cageW + 2, 6);
      wctx.fillStyle = '#525e73'; wctx.fillRect(left, top + 1, cageW, 4);
      wctx.fillStyle = '#b4c2d4'; wctx.fillRect(left + 1, top + 1, cageW - 2, 1);

      // Horizontal center lock bar
      const midY = Math.round(top + cageH * 0.5);
      wctx.fillStyle = '#181e2b'; wctx.fillRect(left, midY - 2, cageW, 4);
      wctx.fillStyle = '#748296'; wctx.fillRect(left + 1, midY - 1, cageW - 2, 2);

      // Center lock emblem
      if (isApproved) {
        drawPixelSteppedGlow(wctx, cx, midY, 16, 'rgba(16, 185, 129, 0.38)', 'rgba(16, 185, 129, 0.16)', null);
        wctx.fillStyle = '#064e3b'; wctx.fillRect(cx - 7, midY - 6, 14, 12);
        wctx.fillStyle = '#10b981'; wctx.fillRect(cx - 6, midY - 5, 12, 10);
        wctx.fillStyle = '#d1fae5';
        wctx.fillRect(cx - 3, midY, 2, 2);
        wctx.fillRect(cx - 1, midY + 2, 2, 2);
        wctx.fillRect(cx + 1, midY, 2, 2);
        wctx.fillRect(cx + 3, midY - 2, 2, 2);
      } else {
        const pulseRev = isRevision && Math.sin(frameTick * 0.2) > 0;
        wctx.fillStyle = '#181e2b'; wctx.fillRect(cx - 5, midY - 5, 10, 10);
        wctx.fillStyle = pulseRev ? '#fde047' : '#d97706'; wctx.fillRect(cx - 4, midY - 4, 8, 8);
        wctx.fillStyle = '#fef3c7'; wctx.fillRect(cx - 3, midY - 3, 3, 2);
        wctx.fillStyle = '#181e2b'; wctx.fillRect(cx - 1, midY, 2, 3);
      }
    }

    function drawPixelTacticalReticle(cx, cy, halfW, halfH, isSelected, isCritical) {
      const ix = Math.round(cx), iy = Math.round(cy);
      const hw = Math.round(halfW), hh = Math.round(halfH);
      const col = isSelected ? '#38bdf8' : (isCritical ? '#fb7185' : '#fbbf24');
      const len = 8;
      wctx.fillStyle = col;
      // Top-left
      wctx.fillRect(ix - hw, iy - hh, len, 2); wctx.fillRect(ix - hw, iy - hh, 2, len);
      // Top-right
      wctx.fillRect(ix + hw - len, iy - hh, len, 2); wctx.fillRect(ix + hw - 2, iy - hh, 2, len);
      // Bottom-left
      wctx.fillRect(ix - hw, iy + hh - 2, len, 2); wctx.fillRect(ix - hw, iy + hh - len, 2, len);
      // Bottom-right
      wctx.fillRect(ix + hw - len, iy + hh - 2, len, 2); wctx.fillRect(ix + hw - 2, iy + hh - len, 2, len);
    }

    function drawSproutingWings(cx, cy, growth, scale = 0.78) {
      const g = Math.max(0, Math.min(1, growth));
      if (g <= 0.02) return;
      const ease = 1 - Math.pow(1 - g, 2);
      const flap = Math.sin(frameTick * 0.38) * 5 * ease;
      const ix = Math.round(cx), iy = Math.round(cy);
      [-1, 1].forEach(dir => {
        const shX = ix + dir * Math.round(8 * scale);
        const shY = iy - Math.round(2 * scale);
        const elX = shX + dir * Math.round((12 + 16 * ease) * scale);
        const elY = shY - Math.round((8 + 20 * ease) * scale - flap * 0.5);
        const tipX = shX + dir * Math.round((18 + 38 * ease) * scale);
        const tipY = shY - Math.round((12 + 30 * ease) * scale - flap);
        const midX = shX + dir * Math.round((16 + 32 * ease) * scale);
        const midY = shY + Math.round((2 - 8 * ease) * scale + flap * 0.4);
        const lowX = shX + dir * Math.round((10 + 18 * ease) * scale);
        const lowY = shY + Math.round((10 + 6 * ease) * scale);
        pxPoly(wctx, [[shX, shY], [elX, elY], [tipX, tipY], [midX, midY], [lowX, lowY]], '#7a251c');
        pxPoly(wctx, [[elX, elY], [tipX - dir * 3, tipY + 4], [midX - dir * 2, midY], [lowX, lowY - 2]], '#c44929');
        pxPoly(wctx, [[elX, elY + 2], [tipX - dir * 8, tipY + 8], [midX - dir * 6, midY - 1]], '#e87f3c');
        pxLine(wctx, shX, shY, elX, elY, Math.max(1.5, 3.2 * scale), '#8f312b');
        pxLine(wctx, elX, elY, tipX, tipY, Math.max(1.2, 2.5 * scale), '#c44c33');
        pxLine(wctx, elX, elY, midX, midY, Math.max(1, 1.8 * scale), '#8f312b');
      });
    }

    function drawBakedEntity(c, vs, castle) {
      if (vs.dissolving) wctx.globalAlpha = Math.max(0, 1 - vs.dissolveT);

      const isNetted = c.status === STATUS.INVESTIGATING;
      const isCaged = c.status === STATUS.REVIEW || c.status === STATUS.REVISION || c.status === STATUS.APPROVED || vs.cageDropping;

      if (isCaged) {
        // STRICT 3-LAYER IRON CONTAINMENT CAGE (ZERO CLIPPING)
        let rattleX = 0;
        let rattleY = 0;
        if (!state.motionPaused) {
          if (vs.rattleTimer > 0) {
            rattleX = Math.round(Math.sin(frameTick * 1.65) * 3);
            rattleY = Math.abs(Math.cos(frameTick * 1.65)) > 0.65 ? -1 : 0;
          } else if (c.status === STATUS.REVISION) {
            const cycle = (frameTick + Math.round(vs.x) * 3) % 88;
            if (cycle < 26) {
              rattleX = Math.round(Math.sin(frameTick * 1.45) * 2.4);
              rattleY = Math.abs(Math.cos(frameTick * 1.45)) > 0.7 ? -1 : 0;
            }
          }
        }
        const cageCx = Math.round(vs.x + rattleX);
        const cageFloorY = Math.round(vs.y + 6 + rattleY - (1 - vs.cageDrop) * 140);
        const cageFloorTopY = cageFloorY - 6;

        // Layer 1: Back bars, interior shadow & floor plinth
        drawIronCageBack(cageCx, cageFloorY);

        // Layer 2: Compact caged sprite seated squarely ON TOP OF iron floor plinth
        const evolveCage = vs.evolving && vs.evolveT < 0.5;
        if (vs.evolving) {
          const glow = evolveCage ? 0.14 + vs.evolveT * 0.48 : Math.max(0, 0.46 * (1 - (vs.evolveT - 0.5) / 0.5));
          if (glow > 0.02) {
            drawPixelSteppedGlow(wctx, cageCx, cageFloorTopY - 20, Math.round(18 + glow * 26),
              `rgba(255, 248, 196, ${(glow * 0.8).toFixed(2)})`,
              `rgba(234, 88, 12, ${(glow * 0.55).toFixed(2)})`, null);
          }
          if (evolveCage) drawSproutingWings(cageCx, cageFloorTopY - 20, vs.evolveT / 0.5, 0.55);
        }
        const bank = (c.attackerType === 'dragon' && !evolveCage) ? SPRITES.dragon.caged : SPRITES.ogre.caged;
        const spr = bank[Math.floor(vs.animFrame * 0.45) % bank.length];
        const drawX = Math.round(cageCx - spr.width * 0.5);
        const drawY = Math.round(cageFloorTopY - spr.height + 1);
        wctx.drawImage(spr, drawX, drawY);

        // Layer 3: Specular steel front bars, cornice, lock bar & seal
        drawIronCageFront(cageCx, cageFloorY, c.status === STATUS.REVISION, c.status === STATUS.APPROVED);

        vs.hitX = cageCx;
        vs.hitY = cageFloorY - 30;
        vs.hitR = 40;

        if (!vs.arriving && (state.selectedCaseId === c.id || state.hoveredCaseId === c.id)) {
          drawPixelTacticalReticle(cageCx, cageFloorY - 30, 44, 36, state.selectedCaseId === c.id, c.severity === 'CRITICAL');
        }
        wctx.globalAlpha = 1;
        return;
      }

      if (isNetted && !vs.netProjectile && !vs.falling) {
        const evolveNet = vs.evolving && vs.evolveT < 0.5;
        if (vs.evolving) {
          const glow = evolveNet ? 0.14 + vs.evolveT * 0.48 : Math.max(0, 0.46 * (1 - (vs.evolveT - 0.5) / 0.5));
          if (glow > 0.02) {
            drawPixelSteppedGlow(wctx, vs.x, vs.y - 20, Math.round(18 + glow * 26),
              `rgba(255, 248, 196, ${(glow * 0.8).toFixed(2)})`,
              `rgba(234, 88, 12, ${(glow * 0.55).toFixed(2)})`, null);
          }
          if (evolveNet) drawSproutingWings(vs.x, vs.y - 20, vs.evolveT / 0.5, 0.55);
        }
        const isDragon = c.attackerType === 'dragon' && !evolveNet;
        const bank = isDragon ? SPRITES.dragon.caged : SPRITES.ogre.caged;
        const spr = bank[Math.floor(vs.animFrame * 0.5) % bank.length];
        const drawX = Math.round(vs.x - spr.width * 0.5);
        const drawY = Math.round(vs.y - spr.height + 2);
        wctx.drawImage(spr, drawX, drawY);
        drawCaptureNet(vs.x, vs.y + 2, isDragon ? 66 : 54, isDragon ? 44 : 46);
        vs.hitX = vs.x;
        vs.hitY = vs.y - (isDragon ? 20 : 21);
        vs.hitR = isDragon ? 36 : 32;
        if (vs.netFlash > 0) {
          drawPixelSteppedGlow(wctx, vs.x, vs.y - 12, 24, `rgba(224, 242, 254, ${vs.netFlash})`, null, null);
          if (!state.motionPaused) vs.netFlash = Math.max(0, vs.netFlash - 0.08);
        }
        if (!vs.arriving && (state.selectedCaseId === c.id || state.hoveredCaseId === c.id)) {
          drawPixelTacticalReticle(vs.hitX, vs.hitY, vs.hitR + 2, vs.hitR + 2, state.selectedCaseId === c.id, c.severity === 'CRITICAL');
        }
        wctx.globalAlpha = 1;
        return;
      }

      if (vs.evolving) {
        if (vs.evolveT < 0.5) {
          const p = vs.evolveT / 0.5;
          const wobble = state.motionPaused ? 0 : Math.round(Math.sin(frameTick * 1.9) * 1.8);
          drawPixelSteppedGlow(wctx, vs.x, vs.y - 26, Math.round(24 + p * 30),
            `rgba(255, 248, 196, ${(0.16 + p * 0.34).toFixed(2)})`,
            `rgba(234, 88, 12, ${(0.12 + p * 0.24).toFixed(2)})`, null);
          drawSproutingWings(vs.x + wobble, vs.y - 28, Math.min(1, vs.evolveT / 0.44), 0.78);
          const spr = SPRITES.ogre.roar[0];
          const drawScale = vs.scale * 0.72;
          wctx.save();
          wctx.translate(Math.round(vs.x + wobble), Math.round(vs.y - 24));
          wctx.scale(drawScale, drawScale);
          wctx.drawImage(spr, -Math.round(spr.width * 0.5), -Math.round(spr.height * 0.5));
          wctx.restore();
          vs.hitX = vs.x; vs.hitY = vs.y - 24; vs.hitR = 34;
        } else {
          const q = (vs.evolveT - 0.5) / 0.5;
          const aura = Math.max(0, 0.55 * (1 - q));
          if (aura > 0.03) {
            drawPixelSteppedGlow(wctx, vs.x, vs.y, Math.round(28 + (1 - q) * 34),
              `rgba(255, 248, 196, ${(aura * 0.85).toFixed(2)})`,
              `rgba(234, 88, 12, ${(aura * 0.55).toFixed(2)})`, null);
          }
          const bank = vs.evolveT < 0.68 ? SPRITES.dragon.roar : SPRITES.dragon.fly;
          const spr = bank[Math.floor(vs.animFrame) % bank.length];
          const drawScale = vs.scale * 0.72;
          wctx.save();
          wctx.translate(Math.round(vs.x), Math.round(vs.y));
          wctx.scale(drawScale * vs.facing, drawScale);
          wctx.drawImage(spr, -Math.round(spr.width * 0.5), -Math.round(spr.height * 0.5));
          wctx.restore();
          vs.hitX = vs.x; vs.hitY = vs.y - 2; vs.hitR = 34 * Math.min(1.25, vs.scale);
        }
      } else if (c.attackerType === 'dragon') {
        let bank = SPRITES.dragon.fly;
        if (vs.falling) bank = SPRITES.dragon.net;
        else if (vs.attackPhase === 'inhale') bank = SPRITES.dragon.inhale;
        else if (vs.attackPhase === 'fire') bank = SPRITES.dragon.fire;
        else if (vs.attackPhase === 'roar') bank = SPRITES.dragon.roar;

        const spr = bank[Math.floor(vs.animFrame) % bank.length];
        const drawScale = vs.scale * 0.72;

        wctx.save();
        wctx.translate(Math.round(vs.x), Math.round(vs.y));
        wctx.scale(drawScale * vs.facing, drawScale);
        wctx.drawImage(spr, -Math.round(spr.width * 0.5), -Math.round(spr.height * 0.5));
        wctx.restore();

        if (vs.attackPhase === 'fire' && c.status === STATUS.NEW && !vs.falling) {
          const mouthX = vs.x + vs.facing * 36 * drawScale;
          const mouthY = vs.y - 10 * drawScale;
          drawFireBreathVFX(mouthX, mouthY, castle.x, castle.y - 38);
        }

        vs.hitX = vs.x;
        vs.hitY = vs.y - 2;
        vs.hitR = 34 * Math.min(1.25, vs.scale);
      } else {
        let bank = SPRITES.ogre.idle;
        if (vs.falling) bank = SPRITES.ogre.net;
        else if (vs.arriving) bank = SPRITES.ogre.march;
        else if (vs.attackPhase === 'windup') bank = SPRITES.ogre.windup;
        else if (vs.attackPhase === 'smash') bank = SPRITES.ogre.smash;
        else if (vs.attackPhase === 'roar') bank = SPRITES.ogre.roar;

        const spr = bank[Math.floor(vs.animFrame) % bank.length];
        const drawScale = vs.scale * 0.72;

        wctx.save();
        wctx.translate(Math.round(vs.x), Math.round(vs.y - 24));
        wctx.scale(drawScale, drawScale);
        wctx.drawImage(spr, -Math.round(spr.width * 0.5), -Math.round(spr.height * 0.5));
        wctx.restore();

        vs.hitX = vs.x;
        vs.hitY = vs.y - 22;
        vs.hitR = 30;
      }

      if (vs.netFlash > 0) {
        drawPixelSteppedGlow(wctx, vs.x, vs.y - 12, 24, `rgba(224, 242, 254, ${vs.netFlash})`, null, null);
        if (!state.motionPaused) vs.netFlash = Math.max(0, vs.netFlash - 0.08);
      }

      if (!vs.arriving && (state.selectedCaseId === c.id || state.hoveredCaseId === c.id)) {
        drawPixelTacticalReticle(vs.hitX, vs.hitY, vs.hitR + 2, vs.hitR + 2, state.selectedCaseId === c.id, c.severity === 'CRITICAL');
      }

      wctx.globalAlpha = 1;
    }

    function updateAndDrawScene(ts = performance.now()) {
      if (document.hidden) {
        lastFrameTs = 0;
        frame = requestAnimationFrame(updateAndDrawScene);
        return;
      }
      const dt = lastFrameTs ? Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000)) : 1 / 60;
      lastFrameTs = ts;
      const step = dt * 60;
      if (!state.motionPaused) frameTick++;

      // Smooth inertia panning + refresh-rate-independent camera damping with snap
      if (!cam.dragging && (Math.abs(cam.vx) > 0.05 || Math.abs(cam.vy) > 0.05)) {
        cam.targetX += cam.vx * step;
        cam.targetY += cam.vy * step;
        const damp = Math.pow(0.89, step);
        cam.vx *= damp;
        cam.vy *= damp;
        clampCamera();
      }
      const camMoving = Math.abs(cam.targetX - cam.x) > 0.2 || Math.abs(cam.targetY - cam.y) > 0.2 || Math.abs(cam.targetZoom - cam.zoom) > 0.001 || Math.abs(cam.vx) > 0.05 || Math.abs(cam.vy) > 0.05;
      const camAlpha = 1 - Math.exp(-6.5 * dt);
      if (Math.abs(cam.targetX - cam.x) < 0.2) cam.x = cam.targetX; else cam.x += (cam.targetX - cam.x) * camAlpha;
      if (Math.abs(cam.targetY - cam.y) < 0.2) cam.y = cam.targetY; else cam.y += (cam.targetY - cam.y) * camAlpha;
      if (Math.abs(cam.targetZoom - cam.zoom) < 0.001) cam.zoom = cam.targetZoom; else cam.zoom += (cam.targetZoom - cam.zoom) * camAlpha;

      // Update Entity State Machines
      cases.forEach(c => {
        const vs = visualStates[c.id];
        const castle = CASTLES.find(cs => cs.id === c.endpoint);
        if (!vs || !castle) return;

        if (!state.motionPaused) {
          vs.animFrame += c.attackerType === 'dragon' ? 0.14 : 0.10;
        }

        if (vs.arriving) {
          if (state.motionPaused) {
            vs.arriving = false; vs.scale = 1;
            vs.x = c.attackerType === 'dragon' ? castle.orbitCenter.x + castle.orbitRx : castle.gateSpot.x;
            vs.y = c.attackerType === 'dragon' ? castle.orbitCenter.y : castle.gateSpot.y;
          } else if (c.attackerType === 'dragon') {
            vs.arriveT = Math.min(1, vs.arriveT + 0.017);
            const ease = 1 - Math.pow(1 - vs.arriveT, 3);
            const startX = cam.x + 160;
            const startY = WORLD_H + 140;
            const endX = castle.orbitCenter.x + castle.orbitRx;
            const endY = castle.orbitCenter.y;
            vs.x = startX + (endX - startX) * ease - Math.sin(vs.arriveT * Math.PI) * 110;
            vs.y = startY + (endY - startY) * ease;
            vs.scale = 2.8 - 1.8 * ease;
            vs.facing = endX < startX ? -1 : 1;
            vs.behindTower = false;
            if (vs.arriveT > 0.72) vs.attackPhase = 'fire';
            if (vs.arriveT >= 1) {
              vs.arriving = false; vs.attackPhase = 'fly'; vs.orbitAngle = 0;
              hitCastle(castle.id, 3.0);
              spawnParticles(castle.x, castle.y - 38, 22, ['#fff8c4', '#f2a833', '#ea580c'], 2.4);
            }
          } else {
            vs.arriveT = Math.min(1, vs.arriveT + 0.013);
            const { idx } = getEntitySlotOffset(c);
            const gate = computeGateSlot(castle, idx);
            const destX = gate.x;
            const destY = gate.y;
            vs.x = castle.approachStart.x + (destX - castle.approachStart.x) * vs.arriveT;
            vs.y = castle.approachStart.y + (destY - castle.approachStart.y) * vs.arriveT;
            vs.scale = 1;
            if (frameTick % 14 === 0) {
              spawnParticles(vs.x, vs.y + 4, 5, ['#98a5b5', '#525e73'], 1.2);
            }
            if (vs.arriveT >= 1) {
              vs.arriving = false; vs.attackPhase = 'windup'; vs.phaseTimer = 22;
            }
          }
          return;
        }

        if (vs.evolving) {
          if (state.motionPaused) {
            vs.evolving = false; vs.evolveT = 0; vs.evolveBurst = false; vs.scale = 1;
          } else {
            vs.evolveT = Math.min(1, vs.evolveT + 0.0095);
            if (vs.evolveT < 0.75 && frameTick % 4 === 0) {
              spawnParticles(vs.x + (Math.random() - 0.5) * 26, vs.y - 18, 3, ['#fff8c4', '#f2a833', '#ea580c', '#dc2626'], 1.4, true, -0.02);
            }
            if (vs.evolveT >= 0.5 && !vs.evolveBurst) {
              vs.evolveBurst = true;
              hitCastle(castle.id, 3.4);
              spawnParticles(vs.x, vs.y - 18, 28, ['#fff8c4', '#f2a833', '#ea580c', '#dc2626'], 2.8, true, 0.02);
            }
            if (c.status === STATUS.NEW) {
              if (vs.evolveT < 0.52) {
                vs.x = vs.evolveStartX;
                vs.y = vs.evolveStartY;
                vs.behindTower = false;
                vs.scale = 1;
              } else {
                const lift = 1 - Math.pow(1 - (vs.evolveT - 0.52) / 0.48, 3);
                const targetX = castle.orbitCenter.x + Math.cos(vs.orbitAngle) * castle.orbitRx;
                const targetY = castle.orbitCenter.y + Math.sin(vs.orbitAngle) * castle.orbitRy;
                const liftFromY = vs.evolveStartY - 24;
                vs.x = vs.evolveStartX + (targetX - vs.evolveStartX) * lift;
                vs.y = liftFromY + (targetY - liftFromY) * lift;
                vs.facing = targetX < vs.evolveStartX ? -1 : 1;
                vs.behindTower = false;
                vs.scale = 0.85 + 0.19 * lift;
                if (frameTick % 3 === 0) {
                  spawnParticles(vs.x, vs.y + 6, 2, ['#f2a833', '#ea580c', '#dc2626'], 1.0, false, 0.01);
                }
              }
            }
            if (vs.evolveT >= 1) {
              vs.evolving = false; vs.evolveT = 0; vs.evolveBurst = false; vs.attackPhase = 'fly';
            }
          }
        }

        if (c.status === STATUS.NEW && !vs.netProjectile && !vs.falling && !vs.evolving) {
          if (c.attackerType === 'dragon') {
            if (!state.motionPaused) vs.orbitAngle += 0.021;
            const cosA = Math.cos(vs.orbitAngle);
            const sinA = Math.sin(vs.orbitAngle);
            vs.x = castle.orbitCenter.x + cosA * castle.orbitRx;
            vs.y = castle.orbitCenter.y + sinA * castle.orbitRy;
            vs.behindTower = sinA < 0;
            vs.scale = vs.behindTower ? 0.84 : 1.04;
            vs.facing = sinA >= 0 ? -1 : 1;

            if (!vs.behindTower) {
              if (cosA > 0.45 && cosA < 0.72) vs.attackPhase = 'inhale';
              else if (cosA > -0.35 && cosA <= 0.45) {
                vs.attackPhase = 'fire';
                if (!state.motionPaused && frameTick % 6 === 0) {
                  spawnParticles(castle.x + (Math.random() - 0.5) * 24, castle.y - 38, 4, ['#fff8c4', '#f2a833', '#ea580c'], 1.8);
                  hitCastle(castle.id, 1.8);
                }
              } else if (cosA <= -0.35 && cosA > -0.65) {
                vs.attackPhase = 'roar';
                if (!state.motionPaused && frameTick % 10 === 0) {
                  spawnParticles(vs.x + vs.facing * 24, vs.y - 10, 2, ['#748296', '#525e73'], 0.8, true, -0.01);
                }
              } else vs.attackPhase = 'fly';
            } else {
              vs.attackPhase = 'fly';
            }
          } else {
            vs.behindTower = false;
            const { idx } = getEntitySlotOffset(c);
            const gate = computeGateSlot(castle, idx);
            if (state.motionPaused) {
              vs.x = gate.x; vs.y = gate.y;
            } else {
              vs.x += (gate.x - vs.x) * 0.14;
              vs.y += (gate.y - vs.y) * 0.14;
            }
            if (!state.motionPaused) {
              vs.phaseTimer--;
              if (vs.phaseTimer <= 0) {
                if (vs.attackPhase === 'idle') {
                  vs.attackPhase = 'windup'; vs.phaseTimer = 24;
                } else if (vs.attackPhase === 'windup') {
                  vs.attackPhase = 'smash'; vs.phaseTimer = 14;
                  hitCastle(castle.id, 2.8);
                  spawnParticles(Math.min(castle.x - 20, vs.x + 28), vs.y - 4, 18, ['#98a5b5', '#e8c67c', '#754e34', '#fff6d1'], 2.4);
                } else if (vs.attackPhase === 'smash') {
                  vs.attackPhase = 'roar'; vs.phaseTimer = 26;
                  spawnParticles(vs.x + 4, vs.y - 38, 6, ['#c4ccd4', '#98a5b5'], 0.9, true, -0.015);
                } else {
                  vs.attackPhase = 'idle'; vs.phaseTimer = 55 + Math.floor(Math.random() * 40);
                }
              }
            }
          }
        }

        if (vs.netProjectile) {
          const np = vs.netProjectile;
          if (state.motionPaused) {
            vs.netProjectile = null; vs.falling = false;
            vs.x = vs.padX; vs.y = vs.padY; vs.scale = 1; vs.behindTower = false;
          } else {
            np.t += 0.05;
            if (np.t >= 1) {
              vs.netProjectile = null; vs.netFlash = 0.85; vs.attackPhase = 'idle';
              vs.behindTower = false; vs.falling = true; vs.fallT = 0;
              vs.fallStartX = vs.x; vs.fallStartY = vs.y;
              spawnParticles(vs.x, vs.y - 8, 20, ['#e0f2fe', '#38bdf8', '#f5c469'], 2.4);
              hitCastle(castle.id, 2.0);
            }
          }
        }

        if (vs.falling) {
          if (state.motionPaused) {
            vs.falling = false; vs.x = vs.padX; vs.y = vs.padY; vs.scale = 1;
          } else {
            vs.fallT = Math.min(1, vs.fallT + 0.048);
            const ease = vs.fallT * vs.fallT;
            vs.x = vs.fallStartX + (vs.padX - vs.fallStartX) * vs.fallT;
            vs.y = vs.fallStartY + (vs.padY - vs.fallStartY) * ease;
            vs.scale = 1;
            if (vs.fallT >= 1) {
              vs.falling = false; hitCastle(castle.id, 2.4);
              spawnParticles(vs.x, vs.y + 4, 24, ['#c4ccd4', '#98a5b5', '#525e73'], 2.2, true, 0.03);
            }
          }
        }

        if (vs.cageDropping) {
          if (state.motionPaused) { vs.cageDropping = false; vs.cageDrop = 1; }
          else {
            vs.cageDrop = Math.min(1, vs.cageDrop + 0.068);
            if (vs.cageDrop >= 1) {
              vs.cageDropping = false; hitCastle(castle.id, 2.4);
              spawnParticles(vs.x, vs.y + 6, 20, ['#c4ccd4', '#38bdf8', '#748296'], 2.0);
            }
          }
        }

        if (vs.rattleTimer > 0 && !state.motionPaused) vs.rattleTimer--;

        if (c.status !== STATUS.NEW && !vs.netProjectile && !vs.falling && !vs.dissolving) {
          if (state.motionPaused) {
            vs.x = vs.padX; vs.y = vs.padY;
          } else {
            vs.x += (vs.padX - vs.x) * 0.16;
            vs.y += (vs.padY - vs.y) * 0.16;
          }
        }

        if (vs.dissolving) {
          if (state.motionPaused) vs.dissolveT = 1;
          else {
            vs.dissolveT += 0.032;
            if (frameTick % 2 === 0) {
              spawnParticles(vs.x + (Math.random() - 0.5) * 34, vs.y - 12, 4, ['#34d399', '#f5c469', '#38bdf8'], 1.5, true, -0.02);
            }
          }
          if (vs.dissolveT >= 1) {
            castleFlash[castle.id] = 1;
            finalizeCloseCase(c.id);
          }
        }
      });

      /* === STEP 1: RENDER ENTIRE WORLD ONTO UNIFORM 1040x585 PIXEL FRAMEBUFFER === */
      const cached = backdropCache[state.theme] ??= bakeBackdrop(state.theme);
      wctx.drawImage(cached, 0, 0);

      // Twinkling crisp 1px-2px pixel stars (night mode)
      if (state.theme === 'night') {
        staticStars.forEach(s => {
          const tw = Math.sin(frameTick * 0.032 + s.phase);
          if (tw > -0.25) {
            wctx.fillStyle = s.bright && tw > 0.45 ? '#e2e8f0' : '#7c92b0';
            wctx.fillRect(s.x, s.y, s.bright ? 2 : 1, 1);
          }
        });
      }

      // Tranquil lake reflections (moonpath/sunpath + warm pier lantern shimmers)
      const reflX = state.theme === 'dusk' ? 520 : 246;
      for (let ry = 492; ry < WORLD_H - 6; ry += 5) {
        const p = (ry - 492) / (WORLD_H - 498);
        const span = Math.round(14 + p * 30);
        const drift = Math.round(Math.sin(frameTick * 0.03 + ry * 0.22) * (4 + p * 5));
        wctx.fillStyle = state.theme === 'dusk' ? 'rgba(252, 210, 141, 0.30)' : 'rgba(204, 224, 250, 0.22)';
        wctx.fillRect(reflX - Math.round(span * 0.5) + drift, ry, span, 2);
      }
      // Warm amber vertical reflection columns below lakeside piers
      [112, 824].forEach(lx => {
        for (let ry = 492; ry < 556; ry += 6) {
          const p = (ry - 492) / 64;
          const drift = Math.round(Math.sin(frameTick * 0.04 + ry * 0.35) * 3);
          wctx.fillStyle = `rgba(251, 191, 36, ${(0.28 * (1 - p * 0.65)).toFixed(2)})`;
          wctx.fillRect(lx - 4 + drift, ry, Math.max(4, Math.round(10 - p * 5)), 2);
        }
      });
      // Subtle ambient water ripples across lake
      for (let rx = 24; rx < WORLD_W - 24; rx += 64) {
        const shift = Math.round(Math.sin(frameTick * 0.028 + rx * 0.03) * 8);
        const wy = 498 + (Math.abs(rx * 13) % 76);
        wctx.fillStyle = state.theme === 'dusk' ? 'rgba(235, 177, 120, 0.18)' : 'rgba(168, 190, 212, 0.16)';
        wctx.fillRect(rx + shift, wy, 14, 1);
      }

      // Gentle rising chimney smoke from cozy hillside cottages
      if (!state.motionPaused && frameTick % 26 === 0 && chimneySmoke.length < 24) {
        const cot = COZY_COTTAGES[Math.floor(frameTick / 26) % COZY_COTTAGES.length];
        chimneySmoke.push({
          x: cot.chimneyX,
          y: cot.chimneyY - 2,
          vx: 0.12 + Math.random() * 0.08,
          vy: -0.22 - Math.random() * 0.1,
          life: 1,
          size: 3
        });
      }
      for (let i = chimneySmoke.length - 1; i >= 0; i--) {
        const sm = chimneySmoke[i];
        if (!state.motionPaused) {
          sm.x += sm.vx + Math.sin(frameTick * 0.04 + i) * 0.08;
          sm.y += sm.vy;
          sm.life -= 0.009;
        }
        if (sm.life <= 0) { chimneySmoke.splice(i, 1); continue; }
        wctx.fillStyle = state.theme === 'dusk'
          ? `rgba(245, 214, 186, ${(sm.life * 0.34).toFixed(2)})`
          : `rgba(186, 206, 232, ${(sm.life * 0.30).toFixed(2)})`;
        const sz = sm.life < 0.5 ? 4 : 3;
        wctx.fillRect(Math.round(sm.x), Math.round(sm.y), sz, sz);
      }

      // Depth-sorted Castles, Dragons, Ogres, Nets & Cages
      const castleSpr = state.theme === 'dusk' ? SPRITES.castle.dusk : SPRITES.castle.night;
      CASTLES.forEach(castle => {
        const castleCases = cases.filter(c => c.endpoint === castle.id && (c.status !== STATUS.RESOLVED || visualStates[c.id]?.dissolving));

        // 1. Entities orbiting BEHIND tower
        castleCases.forEach(c => {
          const vs = visualStates[c.id];
          if (vs && vs.behindTower && !vs.arriving) {
            drawBakedEntity(c, vs, castle);
          }
        });

        // 2. Castle sprite + dynamic overlays with localized hit-shake
        let csx = 0, csy = 0;
        if (castleShake[castle.id] > 0.15 && !state.motionPaused) {
          const amp = castleShake[castle.id];
          csx = Math.round((Math.random() - 0.5) * amp * 2);
          csy = Math.round((Math.random() - 0.5) * amp * 0.7);
          castleShake[castle.id] *= Math.pow(0.84, step);
        } else {
          castleShake[castle.id] = 0;
        }
        wctx.save();
        if (csx || csy) wctx.translate(csx, csy);
        if (castleSpr) {
          wctx.drawImage(castleSpr, Math.round(castle.x - 88), Math.round(castle.y - 128));
        }
        drawCastleDynamicOverlays(castle, castleCases, frameTick);
        wctx.restore();

        // 3. Entities IN FRONT of tower
        castleCases.forEach(c => {
          const vs = visualStates[c.id];
          if (vs && !vs.behindTower && !vs.arriving) drawBakedEntity(c, vs, castle);

          if (vs && vs.netProjectile) {
            const np = vs.netProjectile;
            const t = Math.min(1, np.t);
            const nx = Math.round(np.startX + (vs.x - np.startX) * t);
            const ny = Math.round(np.startY + (vs.y - 10 - np.startY) * t - Math.sin(t * Math.PI) * 58);
            pxLine(wctx, np.startX, np.startY, nx, ny, 1, '#c4ccd4');
            wctx.fillStyle = '#e2e8f0'; wctx.fillRect(nx - 7, ny - 5, 14, 10);
            wctx.fillStyle = '#38bdf8'; wctx.fillRect(nx - 5, ny - 3, 10, 6);
          }
        });
      });

      // Embers & Burst Particles
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        if (!state.motionPaused) { e.x += e.vx + Math.sin(frameTick * 0.1 + i) * 0.15; e.y += e.vy; e.life -= e.decay; }
        if (e.life <= 0) { embers.splice(i, 1); continue; }
        wctx.fillStyle = e.life > 0.5 ? '#fff8c4' : '#ea580c';
        wctx.fillRect(Math.round(e.x), Math.round(e.y), 2, 2);
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        if (!state.motionPaused) { p.x += p.vx; p.y += p.vy; p.vy += p.g; p.life -= p.decay; }
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        wctx.fillStyle = p.color;
        wctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }

      // Slow-drifting golden cozy fireflies across groves & shoreline
      fireflies.forEach(f => {
        const t = frameTick * f.speed + f.phase;
        const fx = Math.round(f.bx + Math.sin(t) * f.radiusX);
        const fy = Math.round(f.by + Math.cos(t * 1.3) * f.radiusY);
        const glow = (Math.sin(t * 2.4) + 1) * 0.5;
        if (glow > 0.18) {
          drawPixelSteppedGlow(
            wctx, fx, fy, 6,
            `rgba(254, 240, 138, ${(glow * 0.28).toFixed(2)})`,
            null, null
          );
          wctx.fillStyle = glow > 0.65 ? '#fef9c3' : '#fbbf24';
          wctx.fillRect(fx, fy, 2, 2);
        }
      });

      // Foreground Swooping Dragons & Marching Ogres
      cases.forEach(c => {
        const vs = visualStates[c.id];
        const castle = CASTLES.find(cs => cs.id === c.endpoint);
        if (vs && vs.arriving && castle) drawBakedEntity(c, vs, castle);
      });

      /* === STEP 2: SHARP-BILINEAR (3X PRESCALE) ON ZOOM, PURE PIXEL ART WHEN SETTLED === */
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const effScale = baseCoverScale * cam.zoom;
      if (camMoving) {
        sctx.imageSmoothingEnabled = false;
        sctx.drawImage(worldCanvas, 0, 0, sharpCanvas.width, sharpCanvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(sharpCanvas, viewW * 0.5 - cam.x * effScale, viewH * 0.5 - cam.y * effScale, WORLD_W * effScale, WORLD_H * effScale);
      } else {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(worldCanvas, Math.round(viewW * 0.5 - cam.x * effScale), Math.round(viewH * 0.5 - cam.y * effScale), Math.ceil(WORLD_W * effScale), Math.ceil(WORLD_H * effScale));
      }
      ctx.restore();

      publishPositions();
      frame = requestAnimationFrame(updateAndDrawScene);
    }
    function update(endpoints, records) {
      const signature = JSON.stringify(endpoints.map(e=>e.id));
      if (signature !== layout) {
        layout = signature;
        const slotOrder = [1, 3, 2, 0];
        CASTLES.splice(0, CASTLES.length, ...endpoints.map((e,i)=>({...castleSlots[slotOrder[i]], id:e.id, name:e.name})));
        backdropCache.night = backdropCache.dusk = null;
      }
      const next = records.filter(c=>CASTLES.some(e=>e.id===c.endpoint) && (c.status!==STATUS.RESOLVED || (visualStates[c.id] && !visualStates[c.id].dissolving))).map(c=>({...c, severity:c.priority.toUpperCase(),attackerType:c.priority==='Critical'?'dragon':'ogre'}));
      const previous = new Map(cases.map(c=>[c.id,c]));
      const active = new Set(next.map(c=>c.id));
      const exits = cases.filter(c=>!active.has(c.id)&&visualStates[c.id]?.dissolving && CASTLES.some(e=>e.id===c.endpoint));
      cases = [...next,...exits];
      for (const c of next) {
        const old = previous.get(c.id), sprite = visualStates[c.id];
        const castle = CASTLES.find(e=>e.id===c.endpoint);
        if (!sprite || !old) initVisualState(c, previous.size > 0 && c.status===STATUS.NEW);
        else {
          if (castle && c.status !== STATUS.NEW) {
            const { groundedIdx } = getEntitySlotOffset(c);
            const isCaged = c.status === STATUS.REVIEW || c.status === STATUS.REVISION || c.status === STATUS.APPROVED;
            const slot = computeGroundedSlot(castle, groundedIdx, isCaged);
            sprite.padX = slot.x;
            sprite.padY = slot.y;
          }
          if (old.attackerType === 'ogre' && c.attackerType === 'dragon' && !state.motionPaused) {
            sprite.evolving = true;
            sprite.evolveT = 0;
            sprite.evolveBurst = false;
            sprite.arriving = false;
            sprite.evolveStartX = sprite.x;
            sprite.evolveStartY = sprite.y;
            if (c.status === STATUS.REVIEW || c.status === STATUS.REVISION || c.status === STATUS.APPROVED) {
              sprite.rattleTimer = 36;
            }
            if (castle) hitCastle(castle.id, 2.6);
            spawnParticles(sprite.x, sprite.y - 24, 18, ['#fff8c4', '#f2a833', '#ea580c', '#dc2626'], 2.2, true, 0.02);
          }
          if (old.status !== c.status) {
            if (c.status === STATUS.INVESTIGATING && old.status === STATUS.NEW) {
              sprite.netProjectile = {t:0,startX:castle.ballistaSpot.x,startY:castle.ballistaSpot.y};
            } else if (c.status === STATUS.REVIEW) {
              sprite.netProjectile = null; sprite.falling = false; sprite.cageDrop=0; sprite.cageDropping=true;
            } else if (c.status === STATUS.APPROVED) {
              spawnParticles(sprite.x,sprite.y-42,24,['#10b981','#6ee7b7','#f5c469'],2,true);
            } else if (c.status === STATUS.REVISION) sprite.rattleTimer=36;
            else if (c.status === STATUS.RESOLVED) { c.status=old.status; sprite.dissolving=true; sprite.dissolveT=0; }
          }
        }
      }
      state.aiRunningForCase=next.find(c=>c.draft_pending)?.id;
      for (const id of Object.keys(visualStates)) if (!cases.some(c=>c.id===id)) delete visualStates[id];
    }
    function focus(id) {
      state.selectedCaseId=id;
      const c=cases.find(c=>c.id===id), spot=CASTLES.find(e=>e.id===c?.endpoint);
      if(spot){cam.vx=0; cam.vy=0; focusCameraOnWorld(spot.x, spot.y-50, 1.30, true);}
      else resetCamera();
    }
    const io = new ResizeObserver(syncViewport);
    io.observe(canvas);
    bakeAllSprites(); syncViewport(); frame=requestAnimationFrame(updateAndDrawScene);
    return {update, focus, reset:resetCamera,
      pause(value){state.motionPaused=value;},
      theme(value){state.theme=value;},
      stop(){cancelAnimationFrame(frame);io.disconnect();},
    };
}

