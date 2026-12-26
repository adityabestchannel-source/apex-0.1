import * as THREE from 'three';
import { CarPhysicsState, InputState } from './types';
import { TrackBuildResult } from './trackBuilder';
import { ParticlePoolSystem } from './particles';

export interface PhysicsEvents {
  impactIntensity: number; // 0 if none, >0 on collision
  heavyImpactHitstop: boolean;
}

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

export function updateCarPhysics(
  cars: CarPhysicsState[],
  input: InputState,
  track: TrackBuildResult,
  particles: ParticlePoolSystem,
  dt: number,
  raceElapsedMs: number,
  canDrive: boolean,
): PhysicsEvents {
  let maxImpact = 0;
  let heavyHitstop = false;

  for (const car of cars) {
    const prevTrackT = car.trackT;

    // 1. Determine driver controls (Player vs AI)
    let throttle = 0;
    let brake = 0;
    let steerInput = 0;
    let handbrake = false;
    let wantNitro = false;

    if (!canDrive) {
      // Allow player to rev engine slightly on grid during countdown
      if (car.isPlayer && input.throttle) {
        car.rpm = THREE.MathUtils.damp(car.rpm, 6400 + Math.sin(raceElapsedMs * 0.03) * 450, 8, dt);
      } else {
        car.rpm = THREE.MathUtils.damp(car.rpm, 1450, 6, dt);
      }
      car.rig.brakeLightMat.emissiveIntensity = !canDrive && car.isPlayer ? 3.0 : 1.4;
      continue;
    }

    if (car.isPlayer && !car.finished) {
      throttle = input.throttle ? 1 : 0;
      brake = input.brake ? 1 : 0;
      steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
      handbrake = input.handbrake;
      wantNitro = input.nitro && car.nitro > 4;
    } else {
      // AI Driver Logic (also drives player car smoothly on cooldown lap after finishing!)
      const lookDist = 14 + car.speed * 0.38;
      const lookT = (car.trackT + lookDist / track.totalLength) % 1;
      const farLookT = (car.trackT + (lookDist + 28) / track.totalLength) % 1;
      const nearSample = track.sampleAtT(lookT);
      const farSample = track.sampleAtT(farLookT);

      // Overtake / traffic avoidance offset
      car.aiOvertakeTimer -= dt;
      if (car.aiOvertakeTimer <= 0) {
        car.aiOvertakeTimer = 0.35 + Math.random() * 0.4;
        // Check if another car is directly ahead on track
        let desiredOffset = THREE.MathUtils.clamp(-farSample.curvature * 28, -4.8, 4.8);
        for (const other of cars) {
          if (other.id === car.id) continue;
          let dT = other.trackT - car.trackT;
          if (dT < -0.5) dT += 1;
          if (dT > 0 && dT < 0.025) {
            const latDiff = Math.abs(other.lateralOffset - car.lateralOffset);
            if (latDiff < 3.4) {
              desiredOffset = other.lateralOffset > 0 ? -4.2 : 4.2;
              break;
            }
          }
        }
        car.aiTargetOffset = desiredOffset;
      }

      const targetPointX =
        nearSample.pos.x + nearSample.right.x * car.aiTargetOffset;
      const targetPointZ =
        nearSample.pos.z + nearSample.right.z * car.aiTargetOffset;

      const toTargetX = targetPointX - car.position.x;
      const toTargetZ = targetPointZ - car.position.z;
      const desiredHeading = Math.atan2(toTargetX, toTargetZ);

      let angleErr = desiredHeading - car.heading;
      while (angleErr > Math.PI) angleErr -= Math.PI * 2;
      while (angleErr < -Math.PI) angleErr += Math.PI * 2;

      steerInput = THREE.MathUtils.clamp(angleErr * 2.4, -1, 1);

      // Corner speed modulation from upcoming curvature
      const upcomingCurv = Math.max(
        Math.abs(nearSample.curvature),
        Math.abs(farSample.curvature),
      );
      const maxCornerSpeed = THREE.MathUtils.clamp(
        (82 - upcomingCurv * 270) * car.aiSpeedFactor,
        24,
        78 * car.aiSpeedFactor,
      );

      if (car.speed < maxCornerSpeed) {
        throttle = car.finished ? 0.62 : 0.96;
      } else if (car.speed > maxCornerSpeed + 8) {
        brake = 0.78;
      } else {
        throttle = 0.28;
      }

      // Occasional AI boost on long straights
      wantNitro =
        !car.finished &&
        upcomingCurv < 0.03 &&
        car.nitro > 45 &&
        car.speed > 42 &&
        car.aiSkillNoise > 0.4;
    }

    // 2. Forward & Right basis vectors (Forward = +Z at heading 0)
    const sinH = Math.sin(car.heading);
    const cosH = Math.cos(car.heading);
    _fwd.set(sinH, 0, cosH);
    // Left is (+cosH, 0, -sinH), Right is (-cosH, 0, sinH)
    _right.set(-cosH, 0, sinH);

    car.forwardSpeed = car.velocity.dot(_fwd);
    car.lateralSpeed = car.velocity.dot(_right);

    // 3. Steering angle & speed-sensitive turn response
    const speedRatio = Math.min(1, Math.abs(car.forwardSpeed) / 72);
    const maxSteer = THREE.MathUtils.lerp(0.56, 0.22, speedRatio * 0.85);
    const targetSteer = steerInput * maxSteer;
    car.steerAngle = THREE.MathUtils.damp(car.steerAngle, targetSteer, 11, dt);

    // 4. Nitro & Engine Thrust
    if (wantNitro && car.nitro > 0 && throttle > 0.2) {
      car.isBoosting = true;
      car.nitro = Math.max(0, car.nitro - 24 * dt);
    } else {
      car.isBoosting = false;
      const rechargeRate = car.isDrifting ? 15 : 2.5;
      car.nitro = Math.min(100, car.nitro + rechargeRate * dt);
    }

    const baseAccel = 31.5;
    const boostMult = car.isBoosting ? 1.48 : 1.0;
    const topSpeed = car.isBoosting ? 87 : 76.5;

    let longAccel = 0;
    if (throttle > 0) {
      // Torque falls off smoothly near top speed
      const speedFactor = Math.max(0.08, 1 - Math.max(0, car.forwardSpeed) / topSpeed);
      longAccel += throttle * baseAccel * boostMult * speedFactor;
    }

    if (brake > 0) {
      if (car.forwardSpeed > 2.5) {
        longAccel -= brake * 46.0;
      } else {
        // Reverse gear
        longAccel -= brake * 16.5;
      }
    }

    // Surface drag & grip multipliers
    const surfaceDrag =
      car.surface === 'gravel' ? 1.45 : car.surface === 'kerb' ? 0.14 : 0.11;
    const aeroDrag = 0.0036 * car.forwardSpeed * Math.abs(car.forwardSpeed);
    longAccel -= car.forwardSpeed * surfaceDrag + aeroDrag;

    if (handbrake && Math.abs(car.forwardSpeed) > 4) {
      longAccel -= Math.sign(car.forwardSpeed) * 14.0;
    }

    // 5. Lateral Tire Grip & Drift Dynamics
    const absLat = Math.abs(car.lateralSpeed);
    const driftThreshold = 4.8;
    car.isDrifting =
      (handbrake && Math.abs(car.forwardSpeed) > 10) ||
      (absLat > driftThreshold && Math.abs(car.forwardSpeed) > 14);
    car.driftSlip = THREE.MathUtils.clamp((absLat - 2.2) / 14, 0, 1);

    let lateralGrip = 9.8;
    if (car.surface === 'gravel') lateralGrip = 4.6;
    else if (handbrake) lateralGrip = 3.1;
    else if (car.isDrifting) lateralGrip = 5.4;

    // Update velocities in car local frame
    let newForward = car.forwardSpeed + longAccel * dt;
    // Clamp reverse speed
    if (newForward < -18) newForward = -18;
    const newLateral = car.lateralSpeed * Math.exp(-lateralGrip * dt);

    // Yaw rate from steering + drift oversteer
    const moveDir = newForward >= -0.5 ? 1 : -1;
    const minTurnFactor = Math.min(1, Math.abs(newForward) / 5.5);
    const driftYawBoost = handbrake ? 1.38 : 1.0;
    const targetYawRate =
      car.steerAngle * 3.15 * minTurnFactor * moveDir * driftYawBoost;
    car.angularVelocity = THREE.MathUtils.damp(car.angularVelocity, targetYawRate, 13, dt);
    car.heading += car.angularVelocity * dt;

    // Reconstruct world velocity along updated heading
    const nSin = Math.sin(car.heading);
    const nCos = Math.cos(car.heading);
    car.velocity.set(
      nSin * newForward - nCos * newLateral,
      0,
      nCos * newForward + nSin * newLateral,
    );
    car.speed = car.velocity.length();

    // Advance world position
    car.position.x += car.velocity.x * dt;
    car.position.z += car.velocity.z * dt;

    // 6. Track Query, Surface Classification & Barrier Collision
    const q = track.queryTrack(car.position.x, car.position.z, car.trackT);
    car.trackT = q.t;
    car.lateralOffset = q.signedOffset;
    car.position.y = q.height;

    const absOff = Math.abs(q.signedOffset);
    if (absOff <= track.trackHalfWidth) {
      car.surface = 'asphalt';
    } else if (absOff <= track.trackHalfWidth + 1.15) {
      car.surface = 'kerb';
    } else {
      car.surface = 'gravel';
    }

    // Barrier collision enforcement
    const maxAllowed = track.barrierHalfWidth - 1.15;
    if (absOff > maxAllowed) {
      const sign = Math.sign(q.signedOffset);
      car.position.x = q.point.x + q.right.x * (sign * maxAllowed);
      car.position.z = q.point.z + q.right.z * (sign * maxAllowed);

      // Reflect outward radial velocity component
      const outwardVel = car.velocity.x * q.right.x + car.velocity.z * q.right.z;
      if (outwardVel * sign > 0) {
        const hitMag = Math.abs(outwardVel);
        car.velocity.x -= q.right.x * outwardVel * 1.35;
        car.velocity.z -= q.right.z * outwardVel * 1.35;
        car.velocity.multiplyScalar(0.84);

        if (car.isPlayer && hitMag > 4.5) {
          const normHit = THREE.MathUtils.clamp(hitMag / 26, 0.15, 1.0);
          maxImpact = Math.max(maxImpact, normHit);
          if (hitMag > 20) heavyHitstop = true;
        }

        // Emit barrier sparks
        if (hitMag > 3) {
          for (let s = 0; s < 5; s++) {
            particles.emit(
              car.position.x + q.right.x * sign * 0.9,
              car.position.y + 0.45,
              car.position.z + q.right.z * sign * 0.9,
              (Math.random() - 0.5) * 9 - q.right.x * sign * 4,
              2 + Math.random() * 5,
              (Math.random() - 0.5) * 9 - q.right.z * sign * 4,
              0xfbbf24,
              0.32,
              0.18,
              0.04,
              -14,
            );
          }
        }
      }
    }

    // 7. Lap & Progress Tracking (wrap around t = 0 finish line)
    let deltaT = car.trackT - prevTrackT;
    if (deltaT < -0.5) {
      // Crossed finish line forward!
      deltaT += 1;
      if (car.maxProgress > 0.75) {
        const lapTime = raceElapsedMs - car.lapStartTime;
        if (lapTime > 4000) {
          car.lastLapTime = lapTime;
          if (car.bestLapTime === null || lapTime < car.bestLapTime) {
            car.bestLapTime = lapTime;
          }
          car.lapStartTime = raceElapsedMs;
          car.lap += 1;
        }
      }
    } else if (deltaT > 0.5) {
      deltaT -= 1;
    }

    const totalProg = car.lap - 1 + car.trackT;
    if (totalProg > car.maxProgress) {
      car.maxProgress = totalProg;
    }

    // 8. Gear, RPM, Suspension Pitch/Roll & Visual Rig Sync
    const kmh = car.speed * 3.6;
    const gearThresholds = [0, 56, 102, 148, 194, 240, 340];
    let gear = 1;
    for (let g = 1; g <= 6; g++) {
      if (kmh >= gearThresholds[g - 1]) gear = g;
    }
    car.gear = gear;
    const gMin = gearThresholds[gear - 1];
    const gMax = gearThresholds[gear];
    const gearFrac = THREE.MathUtils.clamp((kmh - gMin) / (gMax - gMin), 0, 1);
    const targetRpm = 2200 + gearFrac * 6400 + (car.isBoosting ? 400 : 0);
    car.rpm = THREE.MathUtils.damp(car.rpm, targetRpm, 12, dt);

    // Wheel spin & steering
    car.wheelSpin += (car.forwardSpeed / 0.345) * dt;
    const targetPitch = -longAccel * 0.0014;
    const targetRoll = car.angularVelocity * car.speed * 0.0015;
    car.pitch = THREE.MathUtils.damp(car.pitch, THREE.MathUtils.clamp(targetPitch, -0.055, 0.055), 10, dt);
    car.roll = THREE.MathUtils.damp(car.roll, THREE.MathUtils.clamp(targetRoll, -0.09, 0.09), 10, dt);

    const kerbBuzz = car.surface === 'kerb' && car.speed > 8 ? Math.sin(raceElapsedMs * 0.09) * 0.012 : 0;

    car.rig.root.position.set(car.position.x, car.position.y + kerbBuzz, car.position.z);
    car.rig.root.rotation.set(0, car.heading, 0);
    car.rig.bodyGroup.rotation.set(car.pitch, 0, car.roll);

    car.rig.frontLeftHub.rotation.y = car.steerAngle;
    car.rig.frontRightHub.rotation.y = car.steerAngle;
    for (const w of car.rig.wheelMeshes) {
      w.rotation.x = car.wheelSpin;
    }

    // Brake light glow & Nitro afterburner flames
    car.rig.brakeLightMat.emissiveIntensity =
      brake > 0 || handbrake ? 4.2 : throttle > 0 ? 1.1 : 1.6;

    for (const flame of car.rig.exhaustFlames) {
      flame.visible = car.isBoosting;
      if (car.isBoosting) {
        const flicker = 0.85 + Math.random() * 0.45;
        flame.scale.set(1, 1, flicker);
      }
    }

    // Drift tire smoke & gravel dust particles
    if (car.isDrifting && car.speed > 10 && Math.random() < 0.75) {
      for (const side of [-0.85, 0.85]) {
        particles.emit(
          car.position.x - nSin * 1.35 + nCos * side,
          car.position.y + 0.16,
          car.position.z - nCos * 1.35 - nSin * side,
          (Math.random() - 0.5) * 1.4,
          0.7 + Math.random() * 0.9,
          (Math.random() - 0.5) * 1.4,
          0xdbe2ea,
          0.52,
          0.35,
          1.35,
          0.4,
        );
      }
    } else if (car.surface === 'gravel' && car.speed > 8 && Math.random() < 0.65) {
      particles.emit(
        car.position.x - nSin * 1.4 + (Math.random() - 0.5) * 1.4,
        car.position.y + 0.15,
        car.position.z - nCos * 1.4 + (Math.random() - 0.5) * 1.4,
        (Math.random() - 0.5) * 2.2,
        1.2 + Math.random() * 1.4,
        (Math.random() - 0.5) * 2.2,
        0xa89f91,
        0.45,
        0.3,
        1.1,
        -2.5,
      );
    }
  }

  // 9. Car-to-Car Collision Resolution (all pairs)
  const carRadius = 1.42;
  const minDist = carRadius * 2;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.position.x - a.position.x;
      const dz = b.position.z - a.position.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 0.0001 && distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = (minDist - dist) * 0.52;

        a.position.x -= nx * overlap;
        a.position.z -= nz * overlap;
        b.position.x += nx * overlap;
        b.position.z += nz * overlap;

        const rvx = b.velocity.x - a.velocity.x;
        const rvz = b.velocity.z - a.velocity.z;
        const relAlongNormal = rvx * nx + rvz * nz;

        if (relAlongNormal < 0) {
          const impulse = -relAlongNormal * 0.68;
          a.velocity.x -= nx * impulse;
          a.velocity.z -= nz * impulse;
          b.velocity.x += nx * impulse;
          b.velocity.z += nz * impulse;

          const hitStrength = Math.abs(relAlongNormal);
          if ((a.isPlayer || b.isPlayer) && hitStrength > 3.5) {
            maxImpact = Math.max(maxImpact, THREE.MathUtils.clamp(hitStrength / 22, 0.15, 0.95));
            if (hitStrength > 18) heavyHitstop = true;
          }

          if (hitStrength > 3) {
            const mx = (a.position.x + b.position.x) * 0.5;
            const my = (a.position.y + b.position.y) * 0.5 + 0.45;
            const mz = (a.position.z + b.position.z) * 0.5;
            for (let s = 0; s < 4; s++) {
              particles.emit(
                mx,
                my,
                mz,
                (Math.random() - 0.5) * 8,
                2 + Math.random() * 4,
                (Math.random() - 0.5) * 8,
                0xfef08a,
                0.28,
                0.15,
                0.03,
                -12,
              );
            }
          }
        }
      }
    }
  }

  return {
    impactIntensity: maxImpact,
    heavyImpactHitstop: heavyHitstop,
  };
}
