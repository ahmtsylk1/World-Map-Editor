// 1. Şahıs "Yürü & Test Et" Modu:
// 1.8m insan göz hizası, WASD yürüme, Shift koşma, Space zıplama, yüzme, dik yamaç engeli ve pointer-lock / sürükle bakış!
import * as THREE from 'three';
import { HALF } from '../engine/shared.js';
import { t } from './i18n.js';

export class WalkMode {
  constructor(world, cam, canvas, controls, regions) {
    this.world = world;
    this.cam = cam;
    this.canvas = canvas;
    this.controls = controls;
    this.regions = regions;

    this.active = false;
    this.eyeHeight = 1.8;
    this.yaw = 0;
    this.pitch = 0;
    this.pos = new THREE.Vector3();
    this.velY = 0;
    this.onGround = true;
    this.swimming = false;
    this.maxSlopeDeg = 38;
    this._savedCam = null;
    this._savedTarget = null;
    this._dragging = false;
    this._lastX = 0;
    this._lastY = 0;
    this.sound = null;
    this._stepTimer = 0;

    this._onMouseMove = (e) => {
      if (!this.active) return;
      if (document.pointerLockElement === this.canvas) {
        this.yaw -= e.movementX * 0.0024;
        this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - e.movementY * 0.0024));
      } else if (this._dragging) {
        const dx = e.clientX - this._lastX;
        const dy = e.clientY - this._lastY;
        this._lastX = e.clientX;
        this._lastY = e.clientY;
        this.yaw -= dx * 0.0042;
        this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - dy * 0.0042));
      }
    };
    this._onMouseDown = (e) => {
      if (!this.active) return;
      if (e.button === 0) {
        this._dragging = true;
        this._lastX = e.clientX;
        this._lastY = e.clientY;
        if (!document.pointerLockElement && this.canvas.requestPointerLock) {
          try { this.canvas.requestPointerLock(); } catch { /* fallback sürükle */ }
        }
      }
    };
    this._onMouseUp = () => { this._dragging = false; };

    document.addEventListener('mousemove', this._onMouseMove);
    canvas.addEventListener('mousedown', this._onMouseDown);
    document.addEventListener('mouseup', this._onMouseUp);
  }

  setSoundEngine(audio) {
    this.sound = audio;
  }

  enter() {
    if (this.active) return;
    this.active = true;
    this._savedCam = this.cam.position.clone();
    this._savedTarget = this.controls.target.clone();
    this.controls.enabled = false;

    const tx = Math.max(-HALF + 12, Math.min(HALF - 12, this.controls.target.x));
    const tz = Math.max(-HALF + 12, Math.min(HALF - 12, this.controls.target.z));
    const gy = Math.max(this.world.heightAt(tx, tz), this.world.waterY);
    this.pos.set(tx, gy + this.eyeHeight, tz);
    this.velY = 0;

    const dir = new THREE.Vector3();
    this.cam.getWorldDirection(dir);
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = -0.05;

    const hud = document.querySelector('#walk-hud');
    if (hud) hud.classList.remove('hidden');
  }

  exit() {
    if (!this.active) return;
    this.active = false;
    this._dragging = false;
    if (document.pointerLockElement === this.canvas && document.exitPointerLock) {
      document.exitPointerLock();
    }
    if (this._savedCam) this.cam.position.copy(this._savedCam);
    if (this._savedTarget) this.controls.target.copy(this._savedTarget);
    this.controls.enabled = true;
    this.controls.update();

    const hud = document.querySelector('#walk-hud');
    if (hud) hud.classList.add('hidden');
  }

  update(dt, keys) {
    if (!this.active) return;
    const minCos = Math.cos((this.maxSlopeDeg * Math.PI) / 180);

    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const mv = new THREE.Vector3();
    if (keys.KeyW || keys.ArrowUp) mv.add(fwd);
    if (keys.KeyS || keys.ArrowDown) mv.sub(fwd);
    if (keys.KeyD || keys.ArrowRight) mv.add(right);
    if (keys.KeyA || keys.ArrowLeft) mv.sub(right);

    const speed = keys.ShiftLeft ? 14 : 6;
    let curSpeed = 0;
    if (mv.lengthSq() > 0) {
      mv.normalize();
      curSpeed = this.swimming ? speed * 0.7 : speed;
      const nx = Math.max(-HALF + 6, Math.min(HALF - 6, this.pos.x + mv.x * curSpeed * dt));
      const nz = Math.max(-HALF + 6, Math.min(HALF - 6, this.pos.z + mv.z * curSpeed * dt));
      const curH = this.world.heightAt(this.pos.x, this.pos.z);
      const nextH = this.world.heightAt(nx, nz);
      const sl = this.world.slopeAt(nx, nz);
      // Yokuş aşağı serbest, dik yokuş yukarı engel
      if (this.swimming || nextH <= curH + 0.15 || sl >= minCos) {
        this.pos.x = nx;
        this.pos.z = nz;
      } else {
        curSpeed = 0;
      }
    }

    const groundY = this.world.heightAt(this.pos.x, this.pos.z);
    const waterSurface = this.world.waterY;
    this.swimming = groundY < waterSurface - 1.0 && this.pos.y - this.eyeHeight <= waterSurface - 0.1;

    if (this.swimming) {
      const targetY = waterSurface + 0.35;
      this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 4);
      this.velY = 0;
      this.onGround = false;
    } else {
      const footTarget = groundY + this.eyeHeight;
      if (keys.Space && this.onGround) {
        this.velY = 7.4;
        this.onGround = false;
      }
      this.velY -= 19.6 * dt;
      this.pos.y += this.velY * dt;
      if (this.pos.y <= footTarget) {
        this.pos.y = footTarget;
        this.velY = 0;
        this.onGround = true;
      }
    }

    this.cam.position.copy(this.pos);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    this.cam.quaternion.copy(q);

    // Adım sesi (zemine göre: su / kar / taş / çimen)
    if (this.sound && curSpeed > 0.5 && (this.onGround || this.swimming)) {
      this._stepTimer -= dt;
      if (this._stepTimer <= 0) {
        this._stepTimer = this.swimming ? 0.58 : curSpeed > 8 ? 0.32 : 0.48;
        let surf = 'grass';
        if (this.swimming) surf = 'water';
        else {
          const b = this.world.biomeAt(this.pos.x, this.pos.z);
          if (b === 'snow') surf = 'snow';
          else if (b === 'cliff' || b === 'volcanic' || b === 'mesa') surf = 'stone';
        }
        this.sound.playFootstep(surf);
      }
    }

    const hudTxt = document.querySelector('#walk-stats');
    if (hudTxt) {
      const deg = Math.round((Math.acos(Math.max(-1, Math.min(1, this.world.slopeAt(this.pos.x, this.pos.z)))) * 180) / Math.PI);
      const reg = this.regions.getById(this.world.regionAt(this.pos.x, this.pos.z));
      const state = this.swimming
        ? t('walk.state.swim')
        : this.onGround
          ? (curSpeed > 8 ? t('walk.state.run') : curSpeed > 0.1 ? t('walk.state.walk') : t('walk.state.idle'))
          : t('walk.state.air');
      hudTxt.textContent = t('walk.hud', {
        state,
        speed: curSpeed.toFixed(1),
        elev: groundY.toFixed(1),
        slope: deg,
        region: reg ? reg.name : '—',
      });
    }
  }
}
