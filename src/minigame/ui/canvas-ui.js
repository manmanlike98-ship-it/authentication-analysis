/**
 * 抖音小游戏原生 2D Canvas UI 与全触控战斗层（canvas-ui.js）
 * 视觉主题：无畏契约战术斜切 × 赛博霓虹（#0F1923 / #FF4655 / #53E5F0 / #ECE8E1）
 * 叠加方式：绘制在离屏 2D Canvas，再由 bootstrap.js 经 WebGL 正交面片实时合成到 3D 画面上层。
 */

const C = {
  ink: '#0f1923',
  plate: 'rgba(15, 25, 35, 0.78)',
  plateSolid: 'rgba(15, 25, 35, 0.94)',
  bone: '#ece8e1',
  boneDim: 'rgba(236, 232, 225, 0.72)',
  valorant: '#ff4655',
  valorantHot: '#ff6c78',
  signal: '#53e5f0',
  signalHot: '#a5f7fd',
  line: 'rgba(236, 232, 225, 0.24)'
};

function drawChamferRect(ctx, x, y, w, h, cut = 10) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function drawDualChamferRect(ctx, x, y, w, h, cut = 12) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.closePath();
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

class CanvasUI {
  constructor(width, height, safeArea) {
    this.width = width;
    this.height = height;
    this.safe = safeArea || { left: 0, right: 0, top: 0, bottom: 0 };

    // 玩家触控状态（多指独立追踪）
    this.stickId = -1;
    this.stickOriginX = 0;
    this.stickOriginY = 0;
    this.stickCurX = 0;
    this.stickCurY = 0;
    this.stickRadius = 52;
    this.moveX = 0;
    this.moveY = 0;

    this.lookId = -1;
    this.lookLastX = 0;
    this.lookLastY = 0;
    this.lookDx = 0;
    this.lookDy = 0;

    this.fireId = -1;
    this.fireLastX = 0;
    this.fireLastY = 0;

    this.holdActions = new Set(); // fire, interact
    this.pulseActions = new Set(); // jump, reload, pause, cycleWeapon
    this.adsToggle = false;
    this.crouchToggle = false;
    this.autoFire = true;
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('zb_auto_fire') === '0') {
        this.autoFire = false;
      }
    } catch (e) {}

    this.qualityPref = 'low';
    this.hitFlash = 0;
    this.hitKill = false;
    this.hitWeak = false;
    this.btnTouchMap = new Map(); // touchId -> button id
    this.dirty = true;
    this.lastRenderMs = 0;

    this.savedLayout = {};
    try { this.savedLayout = JSON.parse(localStorage.getItem('zb_touch_layout_v1')) || {}; } catch {}
    this.layoutDraft = null;
    this.layoutDrag = null;
    this.titleButtons = [];
    this.modalButtons = [];
    this.hudButtons = [];
    this.layout();
    // Load once. Keep the live city visible until the packaged image is ready.
    if (typeof tt !== 'undefined' && tt.createImage) {
      const art = tt.createImage();
      art.onload = () => { this.titleArt = art; this.dirty = true; };
      art.onerror = () => { this.titleArt = null; };
      art.src = 'ui/lobby-mech.jpg';
    }
  }

  resize(width, height, safeArea) {
    this.width = width;
    this.height = height;
    if (safeArea) this.safe = safeArea;
    this.layout();
    this.dirty = true;
  }

  layout() {
    const w = this.width;
    const h = this.height;
    const sl = Math.max(14, this.safe.left + 8);
    const sr = Math.max(14, this.safe.right + 8);
    const st = Math.max(10, this.safe.top + 6);
    const sb = Math.max(12, this.safe.bottom + 8);

    // 1. 标题页右侧战术操作按钮
    const colW = Math.min(196, Math.round(w * 0.25));
    const colX = w - sr - colW;
    const midY = Math.round(h * 0.5);
    this.titleButtons = [
      { id: 'deploy', label: '开始突袭', x: colX, y: midY - 98, w: colW, h: 46, primary: true },
      { id: 'toggleAutoFire', label: '自动开火：开启', x: colX, y: midY - 44, w: colW, h: 40 },
      { id: 'toggleQuality', label: '画质：省电低画质', x: colX, y: midY + 4, w: colW, h: 40 },
      { id: 'gallery', label: '模型图鉴', x: colX, y: midY + 52, w: colW, h: 40 }
    ];

    this.titleButtons.push({ id: 'layout', label: '自定义触屏按键', x: colX, w: colW, h: 38 });
    const rowH = Math.min(44, Math.floor((h - st - sb) / this.titleButtons.length));
    this.titleButtons.forEach((b, i) => {
      b.y = Math.round((h - rowH * this.titleButtons.length) / 2 + i * rowH);
      b.h = rowH - 6;
    });

    // 2. 战斗内触屏按钮（与 Web 手机端手感完全一致）
    const fireR = h < 340 ? 31 : 36;
    const fireX = w - sr - fireR - 6;
    const fireY = h - sb - fireR - 8;

    const btnR = h < 340 ? 22 : 25;
    this.hudButtons = [
      { id: 'fire', label: '开火', cx: fireX, cy: fireY, r: fireR, shape: 'circle', kind: 'fire' },
      { id: 'ads', label: '瞄准', cx: fireX - fireR - 36, cy: fireY + 6, r: btnR, shape: 'circle', toggle: true },
      { id: 'crouch', label: '蹲伏', cx: fireX - fireR - 94, cy: fireY + 8, r: btnR - 2, shape: 'circle', toggle: true },
      { id: 'jump', label: '跳跃', cx: fireX + 2, cy: fireY - fireR - 34, r: btnR, shape: 'circle' },
      { id: 'reload', label: '换弹', cx: fireX - fireR - 36, cy: fireY - 54, r: btnR - 2, shape: 'circle' },
      { id: 'interact', label: '交互', cx: fireX - fireR - 94, cy: fireY - 52, r: btnR + 1, shape: 'circle', kind: 'interact' },
      { id: 'autofire', label: '自动火', x: fireX - fireR - 64, y: fireY - 118, w: 56, h: 32, shape: 'rect', toggle: true },
      { id: 'cycleWeapon', label: '切枪', x: sl + 72, y: h - sb - 124, w: 56, h: 36, shape: 'rect' },
      { id: 'pause', label: '暂停', x: w - sr - 58, y: st, w: 58, h: 34, shape: 'rect' }
    ];

    for (const button of this.hudButtons) {
      const point = (this.layoutDraft || this.savedLayout)[button.id];
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) this.positionTouchButton(button, point);
    }
    // 3. 弹窗居中按钮（暂停 / 阵亡 / 通关共用坐标区）
    const mw = Math.min(260, Math.round(w * 0.36));
    const mx = Math.round((w - mw) / 2);
    const my = Math.round(h * 0.56);
    this.modalButtons = [
      { id: 'modalPrimary', label: '继续行动', x: mx, y: my, w: mw, h: 46, primary: true },
      { id: 'modalSecondary', label: '重新部署', x: mx, y: my + 56, w: mw, h: 40 }
    ];
  }

  triggerHit(weak, killed) {
    this.hitFlash = killed ? 0.34 : 0.2;
    this.hitWeak = !!weak;
    this.hitKill = !!killed;
  }

  _skinLabel(G) {
    return G.weapon.cx36Reward.equipped ? 'CX-36：切回原版' : 'CX-36：装备闩卫纪念';
  }

  _titleActions(G) {
    if (!G?.weapon?.cx36Reward?.unlocked&&!G?.weapon?.bladeReward?.unlocked) return this.titleButtons;
    const list=[...this.titleButtons];
    if(G.weapon.cx36Reward.unlocked)list.push({...list[0],id:'cx36Skin',label:this._skinLabel(G),primary:false});
    if(G.weapon.bladeReward.unlocked)list.push({...list[0],id:"arcSkin",label:G.weapon.bladeReward.equipped?"弧光 · 切回原版":"弧光 · 装备极昼",primary:false});
    const top = Math.max(10, this.safe.top + 6);
    const bottom = Math.max(12, this.safe.bottom + 8);
    const row = Math.min(44, Math.floor((this.height - top - bottom) / list.length));
    const start = top + Math.round((this.height - top - bottom - row * list.length) / 2);
    return list.map((button, index) => ({ ...button, y: start + index * row, h: row - 6 }));
  }

  _modalSkinAction(state, G) {
    if (state === 'dead' || !G?.weapon?.cx36Reward?.unlocked) return null;
    const primary = this.modalButtons[0];
    return { x: primary.x, y: primary.y - 38, w: primary.w, h: 29, label: this._skinLabel(G) };
  }

  _hitButton(btn, x, y) {
    if (btn.shape === 'circle') {
      return Math.hypot(x - btn.cx, y - btn.cy) <= btn.r + 8;
    }
    return x >= btn.x - 4 && x <= btn.x + btn.w + 4 && y >= btn.y - 4 && y <= btn.y + btn.h + 4;
  }

  clearTouches() {
    if (this.layoutDrag) { this.layoutDrag = null; this.layout(); }
    this.stickId = -1;
    this.lookId = -1;
    this.fireId = -1;
    this.moveX = 0;
    this.moveY = 0;
    this.lookDx = 0;
    this.lookDy = 0;
    this.holdActions.clear();
    this.btnTouchMap.clear();
  }

  galleryButtons() {
    const w = Math.min(104, Math.floor((this.width - this.safe.left - this.safe.right - 48) / 4));
    const gap = 6;
    const x = (this.width - w * 4 - gap * 3) / 2;
    const y = this.height - this.safe.bottom - 50;
    return [
      { id: 'prev', label: '上一个模型', x, y, w, h: 38 },
      { id: 'left', label: '左转', x: x + w + gap, y, w, h: 38 },
      { id: 'right', label: '右转', x: x + 2 * (w + gap), y, w, h: 38 },
      { id: 'next', label: '下一个模型', x: x + 3 * (w + gap), y, w, h: 38 },
      { id: 'close', label: '返回主菜单', x: this.width - this.safe.right - 112, y: this.safe.top + 8, w: 98, h: 38 }
    ];
  }

  drawGallery(ctx, viewer) {
    ctx.save();
    ctx.fillStyle = C.bone;
    ctx.font = 'bold 17px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(viewer.name, this.safe.left + 16, this.safe.top + 32);
    for (const button of this.galleryButtons()) {
      ctx.fillStyle = C.plateSolid;
      ctx.fillRect(button.x, button.y, button.w, button.h);
      ctx.strokeStyle = C.signal;
      ctx.strokeRect(button.x, button.y, button.w, button.h);
      ctx.fillStyle = C.bone;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(button.label, button.x + button.w / 2, button.y + 24);
    }
    ctx.restore();
  }


  positionTouchButton(button, point) {
    const halfW = button.r || button.w / 2, halfH = button.r || button.h / 2;
    const x = Math.max(this.safe.left + halfW + 4, Math.min(point.x * this.width, this.width - this.safe.right - halfW - 4));
    const y = Math.max(this.safe.top + halfH + 4, Math.min(point.y * this.height, this.height - this.safe.bottom - halfH - 4));
    if (button.shape === 'circle') { button.cx = x; button.cy = y; }
    else { button.x = x - halfW; button.y = y - halfH; }
    return { x: x / this.width, y: y / this.height };
  }

  layoutTools() {
    return ['保存', '取消', '恢复默认'].map((label, index) => ({
      label, x: this.safe.left + 8 + index * 70, y: this.safe.top + 8, w: 62, h: 34
    }));
  }

  drawTouchLayout(ctx) {
    ctx.save();
    ctx.fillStyle = C.ink;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.textAlign = 'center';
    ctx.font = 'bold 13px sans-serif';
    for (const b of [...this.hudButtons, ...this.layoutTools()]) {
      const circle = b.shape === 'circle';
      const x = circle ? b.cx : b.x + b.w / 2;
      const y = circle ? b.cy : b.y + b.h / 2;
      ctx.beginPath();
      if (circle) ctx.arc(x, y, b.r, 0, Math.PI * 2);
      else ctx.rect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = C.plateSolid; ctx.fill();
      ctx.strokeStyle = this.layoutDrag?.button === b ? C.valorant : C.signal; ctx.stroke();
      ctx.fillStyle = C.bone; ctx.fillText(b.label, x, y + 4);
    }
    ctx.textAlign = 'left'; ctx.fillStyle = C.boneDim;
    ctx.fillText(this.layoutHint || '拖动战斗按键，完成后点保存', this.safe.left + 10, this.safe.top + 61);
    ctx.restore();
  }

  startLayoutTouch(id, x, y) {
    if (this.layoutDrag) return;
    const tool = this.layoutTools().find(b => this._hitButton(b, x, y));
    if (tool) {
      if (tool.label === '保存') {
        this.savedLayout = { ...this.layoutDraft };
        try { localStorage.setItem('zb_touch_layout_v1', JSON.stringify(this.savedLayout)); } catch {}
      }
      if (tool.label === '恢复默认') this.layoutDraft = {};
      else this.layoutDraft = null;
      this.layoutHint = '';
      this.layout();
      return;
    }
    const button = this.hudButtons.find(b => this._hitButton(b, x, y));
    if (!button) return;
    const cx = button.cx ?? button.x + button.w / 2;
    const cy = button.cy ?? button.y + button.h / 2;
    this.layoutDrag = { id, button, dx: cx - x, dy: cy - y };
    this.layoutHint = '';
  }

  finishLayoutDrag() {
    const drag = this.layoutDrag;
    if (!drag) return;
    const b = drag.button;
    const x = b.cx ?? b.x + b.w / 2, y = b.cy ?? b.y + b.h / 2;
    const overlaps = [...this.hudButtons, ...this.layoutTools()].some(o => {
      if (o === b) return false;
      const dx = Math.abs(x - (o.cx ?? o.x + o.w / 2));
      const dy = Math.abs(y - (o.cy ?? o.y + o.h / 2));
      if (b.r && o.r) return Math.hypot(dx, dy) < b.r + o.r + 4;
      return dx < (b.r || b.w / 2) + (o.r || o.w / 2) + 4 && dy < (b.r || b.h / 2) + (o.r || o.h / 2) + 4;
    });
    if (overlaps) this.layoutHint = '按键重叠，已还原位置';
    else this.layoutDraft[b.id] = { x: x / this.width, y: y / this.height };
    this.layoutDrag = null;
    this.layout();
  }

  onTouchStart(touches, G, callbacks) {
    const state = G && G.game ? G.game.state : 'boot';
    for (const t of touches) {
      const id = t.identifier ?? 0;
      const x = t.clientX ?? t.x ?? 0;
      const y = t.clientY ?? t.y ?? 0;

      if (G?.modelGallery?.active) {
        const viewer = G.modelGallery;
        const hit = this.galleryButtons().find(btn => this._hitButton(btn, x, y));
        if (hit?.id === 'close') viewer.close();
        if (hit?.id === 'prev' || hit?.id === 'next') viewer.select(hit.id === 'next' ? 1 : -1);
        if (hit?.id === 'left' || hit?.id === 'right') viewer.rotate(hit.id === 'left' ? -0.35 : 0.35);
        return;
      }
      if (this.layoutDraft) { this.startLayoutTouch(id, x, y); return; }
      if (state === 'title') {
        for (const btn of this._titleActions(G)) {
          if (this._hitButton(btn, x, y)) {
            if(btn.id==='arcSkin'){G.weapon.toggleBladeSkin();this.dirty=true;return;}if (btn.id === 'cx36Skin') { G.weapon.toggleCx36Skin(); this.dirty = true; return; }
            if (btn.id === 'gallery') { G?.modelGallery?.open(); return; }
            if (btn.id === 'layout') { this.layoutHint = ''; this.layoutDraft = { ...this.savedLayout }; this.clearTouches(); return; }
            if (btn.id === 'deploy') callbacks.deploy && callbacks.deploy();
            else if (btn.id === 'toggleAutoFire') {
              this.autoFire = !this.autoFire;
              try { localStorage.setItem('zb_auto_fire', this.autoFire ? '1' : '0'); } catch (e) {}
            } else if (btn.id === 'toggleQuality') {
              this.qualityPref = this.qualityPref === 'low' ? 'medium' : 'low';
              callbacks.setQuality && callbacks.setQuality(this.qualityPref);
            }
            return;
          }
        }
        continue;
      }

      if (state === 'paused' || state === 'dead' || state === 'complete') {
        const reward = this._modalSkinAction(state, G);
        if (reward && this._hitButton(reward, x, y)) {
          G.weapon.toggleCx36Skin();
          this.dirty = true;
          return;
        }
        for (const btn of this.modalButtons) {
          if (this._hitButton(btn, x, y)) {
            if (btn.id === 'modalPrimary') {
              if (state === 'paused') callbacks.resume && callbacks.resume();
              else if (state === 'dead') callbacks.retry && callbacks.retry();
              else callbacks.restart && callbacks.restart();
            } else if (btn.id === 'modalSecondary') {
              callbacks.restart && callbacks.restart();
            }
            return;
          }
        }
        continue;
      }

      if (state !== 'playing') continue;

      // 先检测战斗按钮命中
      let consumed = false;
      for (const btn of this.hudButtons) {
        if (!this._hitButton(btn, x, y)) continue;
        consumed = true;
        this.btnTouchMap.set(id, btn.id);

        if (btn.id === 'fire') {
          this.holdActions.add('fire');
          if (this.fireId < 0) {
            this.fireId = id;
            this.fireLastX = x;
            this.fireLastY = y;
          }
        } else if (btn.id === 'interact') {
          this.holdActions.add('interact');
          this.pulseActions.add('interact');
        } else if (btn.id === 'ads') {
          this.adsToggle = !this.adsToggle;
        } else if (btn.id === 'crouch') {
          this.crouchToggle = !this.crouchToggle;
        } else if (btn.id === 'autofire') {
          this.autoFire = !this.autoFire;
          try { localStorage.setItem('zb_auto_fire', this.autoFire ? '1' : '0'); } catch (e) {}
          const hud = typeof window !== 'undefined' && window.__TT_HUD_STATE__;
          if (hud) {
            hud.msgText = this.autoFire ? '自动开火：已开启' : '自动开火：已关闭';
            hud.msgUntil = Date.now() + 1800;
          }
        } else if (btn.id === 'jump' || btn.id === 'reload' || btn.id === 'pause' || btn.id === 'cycleWeapon') {
          this.pulseActions.add(btn.id);
        }
        break;
      }
      if (consumed) continue;

      // 左半屏：虚拟摇杆
      if (x < this.width * 0.45 && y > this.height * 0.26 && this.stickId < 0) {
        this.stickId = id;
        this.stickOriginX = x;
        this.stickOriginY = y;
        this.stickCurX = x;
        this.stickCurY = y;
        this.moveX = 0;
        this.moveY = 0;
      } else if (x >= this.width * 0.42 && this.lookId < 0) {
        // 右半屏：滑屏视角瞄准
        this.lookId = id;
        this.lookLastX = x;
        this.lookLastY = y;
      }
    }
  }

  onTouchMove(touches) {
    if (this.layoutDraft) {
      for (const t of touches) {
        const drag = this.layoutDrag;
        if (!drag || drag.id !== (t.identifier ?? 0)) continue;
        this.positionTouchButton(drag.button, {
          x: ((t.clientX ?? t.x) + drag.dx) / this.width,
          y: ((t.clientY ?? t.y) + drag.dy) / this.height
        });
        this.dirty = true;
      }
      return;
    }
    for (const t of touches) {
      const id = t.identifier ?? 0;
      const x = t.clientX ?? t.x ?? 0;
      const y = t.clientY ?? t.y ?? 0;

      if (id === this.stickId) {
        let dx = x - this.stickOriginX;
        let dy = y - this.stickOriginY;
        const len = Math.hypot(dx, dy);
        if (len > this.stickRadius) {
          dx = (dx / len) * this.stickRadius;
          dy = (dy / len) * this.stickRadius;
        }
        this.stickCurX = this.stickOriginX + dx;
        this.stickCurY = this.stickOriginY + dy;
        this.moveX = dx / this.stickRadius;
        this.moveY = -dy / this.stickRadius;
      } else if (id === this.lookId) {
        this.lookDx += (x - this.lookLastX);
        this.lookDy += (y - this.lookLastY);
        this.lookLastX = x;
        this.lookLastY = y;
      } else if (id === this.fireId) {
        // 按住开火键拖动可同步压枪/转向
        this.lookDx += (x - this.fireLastX);
        this.lookDy += (y - this.fireLastY);
        this.fireLastX = x;
        this.fireLastY = y;
      }
    }
  }

  onTouchEnd(touches) {
    if (this.layoutDraft) {
      if (touches.some(t => (t.identifier ?? 0) === this.layoutDrag?.id)) this.finishLayoutDrag();
      return;
    }
    for (const t of touches) {
      const id = t.identifier ?? 0;
      if (id === this.stickId) {
        this.stickId = -1;
        this.moveX = 0;
        this.moveY = 0;
      }
      if (id === this.lookId) this.lookId = -1;
      if (id === this.fireId) this.fireId = -1;

      const btnId = this.btnTouchMap.get(id);
      if (btnId) {
        this.btnTouchMap.delete(id);
        if (btnId === 'fire') {
          let stillHolding = false;
          for (const v of this.btnTouchMap.values()) if (v === 'fire') stillHolding = true;
          if (!stillHolding) this.holdActions.delete('fire');
        }
        if (btnId === 'interact') {
          let stillHolding = false;
          for (const v of this.btnTouchMap.values()) if (v === 'interact') stillHolding = true;
          if (!stillHolding) this.holdActions.delete('interact');
        }
      }
    }
  }

  // 每帧同步触控状态到 3D 引擎 input
  syncToEngine(G) {
    if (!G || !G.input) return;
    const inp = G.input;
    inp.touch = true;
    inp.aimAssist = true;
    inp.autoFire = this.autoFire;

    const playing = G.game && G.game.state === 'playing';
    if (!playing) {
      this.lookDx = 0;
      this.lookDy = 0;
      this.pulseActions.clear();
      return;
    }

    const sens = (inp.sensitivity || 1) * 0.0052;
    inp.move.x = this.moveX;
    inp.move.y = this.moveY;
    inp.look.dx += this.lookDx * sens;
    inp.look.dy += this.lookDy * sens * (inp.invertY ? -1 : 1);
    this.lookDx = 0;
    this.lookDy = 0;

    const firing = this.holdActions.has('fire');
    const autoSprint = this.stickId >= 0 && this.moveY > 0.86 && Math.abs(this.moveX) < 0.42 && !this.crouchToggle && !this.adsToggle && !firing;
    inp.fire = firing;
    inp.ads = this.adsToggle;
    inp.crouch = this.crouchToggle;
    inp.sprint = autoSprint;

    if (this.pulseActions.has('pause') && G.game && G.game.pause) {
      this.pulseActions.delete('pause');
      this.clearTouches();
      G.game.pause();
      return;
    }

    if (this.pulseActions.has('cycleWeapon')) {
      this.pulseActions.delete('cycleWeapon');
      const inventory = G.weapon;
      if (inventory?.profiles?.length && typeof inventory.select === 'function') {
        this.adsToggle=false;inventory.select((inventory.selectedIndex + 1) % inventory.profiles.length);
      }
    }
  }

  render(ctx, dt, G) {
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt);

    const boot = (typeof window !== 'undefined' && window.__TT_BOOT_STATE__) || { done: true, progress: 1, msg: '' };
    if (!boot.done || !G || !G.game) {
      this._renderBoot(ctx, w, h, boot);
      return;
    }

    const state = G.game.state;
    if (state === 'title') {
      if (this.layoutDraft) { this.drawTouchLayout(ctx); return; }
      if (G.modelGallery?.active) this.drawGallery(ctx, G.modelGallery);
      else this._renderTitle(ctx, w, h, G);
    } else if (state === 'playing' || state === 'intro') {
      this._renderHUD(ctx, w, h, G);
    } else if (state === 'paused' || state === 'dead' || state === 'complete') {
      this._renderModal(ctx, w, h, state, G);
    }
  }

  _renderBoot(ctx, w, h, boot) {
    ctx.fillStyle = C.ink;
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;

    // 顶部红色斜切标识
    drawChamferRect(ctx, cx - 96, cy - 84, 192, 24, 8);
    ctx.fillStyle = C.valorant;
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ZERO BREACH // 零点协议', cx, cy - 68);

    // 标题
    ctx.fillStyle = 'rgba(255, 70, 85, 0.35)';
    ctx.font = 'bold 46px sans-serif';
    ctx.fillText('零点突击', cx - 2, cy - 12);
    ctx.fillStyle = C.bone;
    ctx.fillText('零点突击', cx, cy - 12);

    // 进度条
    const barW = Math.min(320, w * 0.64);
    const barX = cx - barW / 2;
    const barY = cy + 20;
    ctx.fillStyle = 'rgba(236, 232, 225, 0.16)';
    ctx.fillRect(barX, barY, barW, 4);
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, C.valorant);
    grad.addColorStop(1, C.signal);
    ctx.fillStyle = grad;
    ctx.fillRect(barX, barY, barW * Math.max(0.04, boot.progress || 0), 4);

    ctx.fillStyle = C.boneDim;
    ctx.font = '13px sans-serif';
    ctx.fillText(boot.msg || '正在启动 3D 霓虹街区...', cx, barY + 28);
    ctx.textAlign = 'left';
  }

  _renderTitle(ctx, w, h, G) {
    const sl = Math.max(18, this.safe.left + 12);

    // Hold the mech's visor between the title and the action column.
    const art = this.titleArt;
    if (art) {
      const scale = Math.max(w / art.width, h / art.height);
      const aw = art.width * scale, ah = art.height * scale;
      ctx.fillStyle = '#050e1b';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(art, w * .46 - aw * .34, (h - ah) * .35, aw, ah);
    }
    const veil = ctx.createLinearGradient(0, 0, w, 0);
    veil.addColorStop(0, '#050e1b');
    veil.addColorStop(.12, '#050e1b');
    veil.addColorStop(.32, 'rgba(5,14,27,.65)');
    veil.addColorStop(.45, 'rgba(5,14,27,.04)');
    veil.addColorStop(.65, 'rgba(5,14,27,.08)');
    veil.addColorStop(1, 'rgba(5,14,27,.82)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);

    // 左侧竖线装饰
    const topY = Math.max(26, Math.round(h * 0.14));
    ctx.fillStyle = 'rgba(255, 70, 85, 0.78)';
    ctx.fillRect(sl, topY, 2, Math.round(h * 0.72));
    ctx.fillStyle = C.signal;
    ctx.fillRect(sl, topY, 2, 44);

    const lx = sl + 16;

    // 协议标签
    drawChamferRect(ctx, lx, topY, 96, 20, 7);
    ctx.fillStyle = C.valorant;
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.font = 'bold 10px monospace';
    ctx.fillText('ZERO BREACH', lx + 8, topY + 14);

    ctx.fillStyle = C.signal;
    ctx.font = '11px sans-serif';
    if (w > 740) ctx.fillText('第七街区 · 赛博雨夜单兵突击', lx + 106, topY + 14);

    // 主标题
    const titleSize = Math.min(h < 360 ? 38 : 48, Math.floor(w * .073));
    ctx.fillStyle = 'rgba(255, 70, 85, 0.32)';
    ctx.font = `900 ${titleSize}px sans-serif`;
    ctx.fillText('零点突击', lx - 2, topY + titleSize + 20);
    ctx.fillStyle = C.bone;
    ctx.fillText('零点突击', lx, topY + titleSize + 20);

    // 副标题简述
    ctx.fillStyle = C.boneDim;
    ctx.font = '12px sans-serif';
    ctx.fillText('切断三处中继闸，突破城区封锁。', lx, topY + titleSize + 44);
    ctx.fillText('进入能源熔炉，击败机甲「闩卫」。', lx, topY + titleSize + 62);

    // 三幕战役卡片（ACT 01 / 02 / 03）
    const cardAreaW = Math.min(440, this.titleButtons[0].x - lx - 12);
    const gap = 8;
    const cardW = Math.floor((cardAreaW - gap * 2) / 3);
    const cardH = h < 360 ? 52 : 60;
    const cardY = h - Math.max(18, this.safe.bottom + 10) - cardH;
    const acts = [
      { k: 'ACT 01', t: '霓虹城区', d: '切断三处中继闸', accent: C.valorant },
      { k: 'ACT 02', t: '北区物流站', d: '回收加密数据', accent: C.signal },
      { k: 'ACT 03', t: '能源熔炉', d: '决战机甲闩卫', accent: C.signal }
    ];
    acts.forEach((a, idx) => {
      const cx = lx + idx * (cardW + gap);
      drawChamferRect(ctx, cx, cardY, cardW, cardH, 8);
      ctx.fillStyle = C.plate;
      ctx.fill();
      ctx.strokeStyle = 'rgba(236, 232, 225, 0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = a.accent;
      ctx.fillRect(cx, cardY, cardW - 8, 2);

      ctx.fillStyle = a.accent;
      ctx.font = 'bold 9px monospace';
      ctx.fillText(a.k, cx + 8, cardY + 16);
      ctx.fillStyle = C.bone;
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(a.t, cx + 8, cardY + 34);
      if (cardH >= 56) {
        ctx.fillStyle = C.boneDim;
        ctx.font = '10px sans-serif';
        ctx.fillText(a.d, cx + 8, cardY + 50);
      }
    });

    // 右侧按钮列
    for (const btn of this._titleActions(G)) {
      let label = btn.label;
      if (btn.id === 'toggleAutoFire') label = this.autoFire ? '自动开火：已开启' : '自动开火：手动模式';
      if (btn.id === 'toggleQuality') label = this.qualityPref === 'low' ? '画质：流畅省电' : '画质：高清均衡';

      if (btn.primary) {
        drawDualChamferRect(ctx, btn.x, btn.y, btn.w, btn.h, 11);
        const bg = ctx.createLinearGradient(btn.x, btn.y, btn.x + btn.w, btn.y + btn.h);
        bg.addColorStop(0, C.valorant);
        bg.addColorStop(1, '#d93242');
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.strokeStyle = '#ff8a94';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 17px sans-serif';
      } else {
        drawChamferRect(ctx, btn.x, btn.y, btn.w, btn.h, 8);
        ctx.fillStyle = C.plate;
        ctx.fill();
        ctx.strokeStyle = btn.id === 'toggleAutoFire' && this.autoFire ? C.signal : 'rgba(236, 232, 225, 0.34)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = btn.id === 'toggleAutoFire' && this.autoFire ? C.signalHot : C.bone;
        ctx.font = 'bold 13px sans-serif';
      }
      ctx.textAlign = 'center';
      ctx.fillText(label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 5);
    }
    ctx.textAlign = 'left';
  }

  _renderHUD(ctx, w, h, G) {
    const sl = Math.max(14, this.safe.left + 8);
    const sr = Math.max(14, this.safe.right + 8);
    const st = Math.max(10, this.safe.top + 6);
    const sb = Math.max(12, this.safe.bottom + 8);
    const hud = (typeof window !== 'undefined' && window.__TT_HUD_STATE__) || {};
    const now = Date.now();
    const player = G.player || { health: 100, maxHealth: 100, yaw: 0 };
    const weapon = G.weapon || {};
    const run = (G.game && G.game.run) || { cut: 0, relays: [] };

    // 1. 左上角：任务目标 + 三闸状态
    const objW = Math.min(220, Math.round(w * 0.28));
    drawChamferRect(ctx, sl, st, objW, 46, 8);
    ctx.fillStyle = C.plate;
    ctx.fill();
    ctx.fillStyle = C.valorant;
    ctx.fillRect(sl, st, 3, 46);

    ctx.fillStyle = C.valorantHot;
    ctx.font = 'bold 9px monospace';
    ctx.fillText('MISSION OBJECTIVE', sl + 10, st + 13);
    ctx.fillStyle = C.bone;
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(hud.objective || '切断三处上行中继', sl + 10, st + 29);

    const totalRelays = Math.max(3, (run.relays && run.relays.length) || hud.relaysTotal || 3);
    const cutRelays = run.cut || hud.relaysCut || 0;
    for (let i = 0; i < totalRelays; i++) {
      ctx.fillStyle = i < cutRelays ? C.signal : 'rgba(236, 232, 225, 0.25)';
      ctx.fillRect(sl + 10 + i * 24, st + 36, 18, 4);
    }

    // 生命值条
    const hp = Math.max(0, Math.round(player.health ?? 100));
    const hpMax = Math.max(1, player.maxHealth || 100);
    const hpCrit = hp < 35;
    const hpY = st + 54;
    ctx.fillStyle = C.plate;
    ctx.fillRect(sl, hpY, 134, 28);
    ctx.fillStyle = hpCrit ? C.valorant : C.signal;
    ctx.fillRect(sl, hpY, 3, 28);
    ctx.fillStyle = hpCrit ? C.valorant : C.bone;
    ctx.font = 'bold 17px monospace';
    ctx.fillText(String(hp), sl + 10, hpY + 20);
    for (let i = 0; i < 10; i++) {
      const filled = (i + 1) / 10 <= hp / hpMax;
      ctx.fillStyle = filled ? (hpCrit ? C.valorant : C.signal) : 'rgba(236, 232, 225, 0.18)';
      ctx.fillRect(sl + 48 + i * 8, hpY + 12, 6, 6);
    }

    // 2. 顶中：指南针 + Boss 血条 + 无线电字幕
    const compW = Math.min(200, Math.round(w * 0.28));
    const compX = Math.round((w - compW) / 2);
    ctx.fillStyle = 'rgba(15, 25, 35, 0.56)';
    ctx.fillRect(compX, st, compW, 24);
    ctx.fillStyle = C.valorant;
    ctx.fillRect(w / 2 - 1, st, 2, 7);

    const deg = (((-(player.yaw || 0) * 180) / Math.PI) % 360 + 360) % 360;
    const dirs = [[0, '北'], [45, '东北'], [90, '东'], [135, '东南'], [180, '南'], [225, '西南'], [270, '西'], [315, '西北']];
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    for (const [d, txt] of dirs) {
      let diff = ((d - deg + 540) % 360) - 180;
      if (Math.abs(diff) > 65) continue;
      const px = w / 2 + (diff / 65) * (compW * 0.45);
      ctx.fillStyle = txt.length === 1 ? C.bone : C.boneDim;
      ctx.fillText(txt, px, st + 19);
    }

    // Boss 血条
    const cg = G.level && G.level.cityGameplay;
    const boss = cg?.boss?.state;
    if (boss?.active && !boss.defeated && boss.hp > 0 && boss.maxHp > 0) {
      const bw = Math.min(260, w * 0.42);
      const bx = (w - bw) / 2;
      const by = st + 30;
      drawDualChamferRect(ctx, bx, by, bw, 30, 8);
      ctx.fillStyle = C.plate;
      ctx.fill();
      ctx.fillStyle = C.valorantHot;
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText('主控机甲 · 闩卫', w / 2, by + 12);
      ctx.fillStyle = 'rgba(236, 232, 225, 0.16)';
      ctx.fillRect(bx + 10, by + 18, bw - 20, 6);
      ctx.fillStyle = C.valorant;
      ctx.fillRect(bx + 10, by + 18, (bw - 20) * Math.min(1, boss.hp / boss.maxHp), 6);
    } else if (hud.markers?.length && player.pos) {
      let target = null;
      let distance = Infinity;
      for (const marker of hud.markers) {
        if (!marker.pos) continue;
        const meters = Math.hypot(marker.pos.x - player.pos.x, marker.pos.z - player.pos.z);
        if (meters < distance) { target = marker; distance = meters; }
      }
      if (target) {
        const bearing = Math.atan2(target.pos.x - player.pos.x, player.pos.z - target.pos.z) * 180 / Math.PI;
        const offset = ((bearing - deg + 540) % 360) - 180;
        const arrow = offset < -12 ? '◀' : offset > 12 ? '▶' : '◆';
        ctx.fillStyle = C.plate;
        ctx.fillRect(compX, st + 25, compW, 18);
        ctx.fillStyle = C.signalHot;
        ctx.fillText(arrow + ' ' + (target.label || target.short || '目标') + ' · ' + Math.round(distance) + ' 米', w / 2, st + 38, compW - 8);
      }
    }

    // 无线电 / 系统提示
    const banner = (hud.warnUntil > now && hud.warnText) || (hud.radioUntil > now && hud.radioText) || (hud.msgUntil > now && hud.msgText) || '';
    if (banner) {
      const by = st + 66;
      const maxChars = Math.max(16, Math.floor((w * 0.56) / 13));
      const shown = banner.length > maxChars ? banner.slice(0, maxChars - 1) + '…' : banner;
      const bw = Math.min(w * 0.62, shown.length * 13 + 28);
      ctx.fillStyle = 'rgba(15, 25, 35, 0.82)';
      ctx.fillRect((w - bw) / 2, by, bw, 26);
      ctx.fillStyle = hud.warnUntil > now ? C.valorant : C.signal;
      ctx.fillRect((w - bw) / 2, by, 3, 26);
      ctx.fillStyle = C.bone;
      ctx.font = '12px sans-serif';
      ctx.fillText(shown, w / 2, by + 17);
    }
    ctx.textAlign = 'left';

    // 3. 右上角：弹药面板（暂停键左侧）
    const ammoX = w - sr - 160;
    ctx.fillStyle = C.plate;
    ctx.fillRect(ammoX, st, 96, 44);
    const mag = weapon.ammo ?? 30;
    const res = weapon.reserve ?? 150;
    const lowAmmo = weapon.selectedId!=="blade" && mag <= 6;
    ctx.fillStyle = lowAmmo ? C.valorant : C.signal;
    ctx.fillRect(ammoX + 93, st, 3, 44);
    ctx.fillStyle = lowAmmo ? C.valorant : C.bone;
    ctx.font = 'bold 24px monospace';
    ctx.fillText(weapon.arc?(weapon.arc.combo?"0"+weapon.arc.combo:"∞"):String(mag), ammoX + 8, st + 26);
    ctx.fillStyle = C.signal;
    ctx.font = 'bold 12px monospace';
    ctx.fillText(weapon.arc?weapon.arc.label:"/ "+res, ammoX + 46, st + 25);
    ctx.fillStyle = C.boneDim;
    ctx.font = '10px sans-serif';
    ctx.fillText(weapon.arc?'防御 '+Math.ceil(weapon.arc.energy)+'%':weapon.state === 'reloading' ? '正在换弹...' : (weapon.name || '零点九式').slice(0, 8), ammoX + 8, st + 40);

    // 4. 中心准星（锁敌时自动变无畏红！）
    const cx = w / 2;
    const cy = h / 2;
    const locked = !!hud.locked;
    if (weapon.cx36HoloActive) {
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = locked ? C.valorantHot : C.signalHot;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0, 9, 15, 0.7)';
      ctx.stroke();
    } else {
      const gap = locked ? 4 : 6;
      const len = locked ? 9 : 8;
      ctx.strokeStyle = locked ? C.valorant : '#e6fbff';
      ctx.lineWidth = locked ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.moveTo(cx - gap - len, cy); ctx.lineTo(cx - gap, cy);
      ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + len, cy);
      ctx.moveTo(cx, cy - gap - len); ctx.lineTo(cx, cy - gap);
      ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + len);
      ctx.stroke();
    }

    // 命中/击杀 X 反馈
    if (this.hitFlash > 0) {
      ctx.strokeStyle = this.hitKill ? C.valorant : (this.hitWeak ? C.signal : '#ffffff');
      ctx.lineWidth = 2.2;
      const d1 = 5, d2 = 13;
      ctx.beginPath();
      ctx.moveTo(cx - d2, cy - d2); ctx.lineTo(cx - d1, cy - d1);
      ctx.moveTo(cx + d2, cy - d2); ctx.lineTo(cx + d1, cy - d1);
      ctx.moveTo(cx - d2, cy + d2); ctx.lineTo(cx - d1, cy + d1);
      ctx.moveTo(cx + d2, cy + d2); ctx.lineTo(cx + d1, cy + d1);
      ctx.stroke();
    }

    // 靠近中继闸交互进度提示
    if (hud.promptLabel) {
      const py = cy + 54;
      ctx.fillStyle = C.plateSolid;
      ctx.fillRect(cx - 86, py - 14, 172, 28);
      ctx.fillStyle = C.valorant;
      ctx.fillRect(cx - 86, py - 14, 3, 28);
      ctx.fillStyle = C.bone;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((hud.promptMode === 'tap' ? '点按[交互] ' : '按住[交互] ') + hud.promptLabel, cx, py + 4);
      if (hud.promptProgress > 0) {
        ctx.fillStyle = C.signal;
        ctx.fillRect(cx - 86, py + 11, 172 * Math.min(1, hud.promptProgress), 3);
      }
      ctx.textAlign = 'left';
    }

    // 5. 左下虚拟摇杆
    const jx = this.stickId >= 0 ? this.stickOriginX : sl + 66;
    const jy = this.stickId >= 0 ? this.stickOriginY : h - sb - 64;
    const nx = this.stickId >= 0 ? this.stickCurX : jx;
    const ny = this.stickId >= 0 ? this.stickCurY : jy;
    ctx.beginPath();
    ctx.arc(jx, jy, this.stickRadius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 25, 35, 0.36)';
    ctx.fill();
    ctx.strokeStyle = this.stickId >= 0 ? C.signal : 'rgba(236, 232, 225, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(nx, ny, 20, 0, Math.PI * 2);
    ctx.fillStyle = this.stickId >= 0 ? 'rgba(83, 229, 240, 0.65)' : 'rgba(236, 232, 225, 0.42)';
    ctx.fill();

    // 6. 右侧与功能触屏按键
    ctx.textAlign = 'center';
    for (const btn of this.hudButtons) {
      let active = false;
      if (btn.id === 'fire') active = this.holdActions.has('fire');
      else if (btn.id === 'interact') active = this.holdActions.has('interact') || !!hud.promptLabel;
      else if (btn.id === 'ads') active = this.adsToggle;
      else if (btn.id === 'crouch') active = this.crouchToggle;
      else if (btn.id === 'autofire') active = this.autoFire;

      if (btn.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(btn.cx, btn.cy, btn.r, 0, Math.PI * 2);
        if (btn.kind === 'fire') {
          ctx.fillStyle = active ? 'rgba(255, 70, 85, 0.62)' : 'rgba(255, 70, 85, 0.28)';
          ctx.strokeStyle = active ? '#ff96a0' : C.valorant;
          ctx.lineWidth = 2.2;
        } else if (btn.kind === 'interact' && hud.promptLabel) {
          ctx.fillStyle = 'rgba(83, 229, 240, 0.34)';
          ctx.strokeStyle = C.signalHot;
          ctx.lineWidth = 2.2;
        } else {
          ctx.fillStyle = active ? 'rgba(83, 229, 240, 0.36)' : 'rgba(15, 25, 35, 0.54)';
          ctx.strokeStyle = active ? C.signal : 'rgba(236, 232, 225, 0.5)';
          ctx.lineWidth = 1.4;
        }
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = btn.kind === 'fire' ? 'bold 14px sans-serif' : 'bold 12px sans-serif';
        ctx.fillText(weapon.arc?({fire:"挥斩",ads:"格挡",reload:"检视"}[btn.id]||btn.label):btn.label, btn.cx, btn.cy + 5);
      } else {
        drawChamferRect(ctx, btn.x, btn.y, btn.w, btn.h, 6);
        if (btn.id === 'autofire' && active) {
          ctx.fillStyle = 'rgba(83, 229, 240, 0.88)';
          ctx.strokeStyle = '#c8fcff';
        } else {
          ctx.fillStyle = 'rgba(15, 25, 35, 0.72)';
          ctx.strokeStyle = 'rgba(236, 232, 225, 0.38)';
        }
        ctx.lineWidth = 1.2;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = btn.id === 'autofire' && active ? '#0b1923' : C.bone;
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 4);
      }
    }
    ctx.textAlign = 'left';
  }

  _renderModal(ctx, w, h, state, G) {
    ctx.fillStyle = 'rgba(8, 14, 21, 0.72)';
    ctx.fillRect(0, 0, w, h);

    const cardW = Math.min(360, Math.round(w * 0.56));
    const cardH = Math.min(250, Math.round(h * 0.76));
    const cx = Math.round((w - cardW) / 2);
    const cy = Math.round((h - cardH) / 2);

    drawChamferRect(ctx, cx, cy, cardW, cardH, 14);
    ctx.fillStyle = C.plateSolid;
    ctx.fill();
    ctx.strokeStyle = 'rgba(236, 232, 225, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const accent = state === 'complete' ? C.signal : C.valorant;
    ctx.fillStyle = accent;
    ctx.fillRect(cx, cy, cardW - 14, 3);

    const run = (G.game && G.game.run) || { time: 0, cut: 0, relays: [] };
    const stats = (G.combat && G.combat.stats) || { shots: 0, hits: 0, kills: 0 };

    ctx.textAlign = 'center';
    const title = state === 'paused' ? '行动暂停' : (state === 'dead' ? '特工倒下' : '撤离完成 · 封锁解除');
    ctx.fillStyle = C.bone;
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(title, w / 2, cy + 42);

    ctx.fillStyle = C.boneDim;
    ctx.font = '13px sans-serif';
    const acc = stats.shots > 0 ? Math.round((stats.hits / stats.shots) * 100) + '%' : '—';
    const info = `耗时 ${fmtTime(run.time)}   ·   中继 ${run.cut}/${(run.relays && run.relays.length) || 3}   ·   击杀 ${stats.kills || 0}   ·   命中 ${acc}`;
    ctx.fillText(info, w / 2, cy + 76);

    const reward = this._modalSkinAction(state, G);
    if (reward) {
      drawChamferRect(ctx, reward.x, reward.y, reward.w, reward.h, 7);
      ctx.fillStyle = C.plate;
      ctx.fill();
      ctx.strokeStyle = C.signal;
      ctx.stroke();
      ctx.fillStyle = C.signalHot;
      ctx.font = 'bold 12px sans-serif';
      const label = state === 'complete' && !G.weapon.cx36Reward.equipped ? '奖励已解锁 · 装备闩卫纪念' : reward.label;
      ctx.fillText(label, reward.x + reward.w / 2, reward.y + reward.h / 2 + 4);
    }

    const primaryLabel = state === 'paused' ? '继续行动' : (state === 'dead' ? '立即重试' : '再次突袭');
    const secondaryLabel = '重新开始行动';
    this.modalButtons.forEach((btn, idx) => {
      const label = idx === 0 ? primaryLabel : secondaryLabel;
      if (btn.primary) {
        drawDualChamferRect(ctx, btn.x, btn.y, btn.w, btn.h, 10);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.fillStyle = state === 'complete' ? '#0b1923' : '#ffffff';
        ctx.font = 'bold 15px sans-serif';
      } else {
        drawChamferRect(ctx, btn.x, btn.y, btn.w, btn.h, 8);
        ctx.fillStyle = 'rgba(236, 232, 225, 0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(236, 232, 225, 0.3)';
        ctx.stroke();
        ctx.fillStyle = C.bone;
        ctx.font = 'bold 13px sans-serif';
      }
      ctx.fillText(label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 5);
    });
    ctx.textAlign = 'left';
  }
}

module.exports = { CanvasUI };
