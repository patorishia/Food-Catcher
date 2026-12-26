'use strict';

const WIDTH = 640;
const HEIGHT = 480;
const START_ZONE = { x: 170, y: 80, w: 300, h: 320 };
const ARM_HOLD_MS = 650;
const BURST_DELAY_MS = 1350;
const SPRINKLE_COLORS = ['#fff0a5', '#ff9ccc', '#f85b9d', '#a875df', '#64d8d0', '#fff4f8', '#ffe2a0'];

let game, camera, detector, ui;
let pose = null;
let bodyData = null;
let smoothBody = null;
let lastPoseAt = 0;
let cameraState = 'idle';
let cameraRequest = 0;
let detectionGeneration = 0;
let detectionTimer = null;
let inGame = false;
let keyboardMode = false;
let keyboardPose = { x: WIDTH / 2, y: 175 };
let keyboardVelocityX = 0;
let keyboardArmsFlashUntil = 0;
const heldKeys = new Set();
let paused = false;
let countdownStart = null;
let flashUntil = 0;
let flashText = '';
let highScore = 0;
let healthyImages = [], extraImages = [], goldenApple;
let sounds = {};

// AR balloon belly & visual effects state
let visualBelly = 0;
let bellyBounce = 0;
let bellyBounceVel = 0;
let bellyGlowUntil = 0;
let bellyGlowStrong = false;
let hudGlowUntil = 0;
let celebrationUntil = 0;
let armHoldStart = null;
let shakeUntil = 0;
let pendingGameOverAt = 0;
let lastBellyAnchor = { x: WIDTH / 2, y: HEIGHT / 2 + 65, w: 120, h: 120, angle: 0 };
let particles = [];
let shockwaves = [];
let reducedMotion = false;

// Sound settings & retro chiptune background music loop
let soundSettings = {
    musicEnabled: true,
    musicVolume: 0.45,
    sfxEnabled: true,
    sfxVolume: 0.75
};
let bgmTimer = null;
let bgmStep = 0;
let bgmGainNode = null;
let bgmActive = false;

function preload() {
    healthyImages = [
        loadImage('images/apple.png'), loadImage('images/broccoli.png'),
        loadImage('art/egg.svg'), loadImage('art/bread.svg')
    ];
    extraImages = ['french-fries', 'pizza', 'donut'].map(name => loadImage('images/' + name + '.png'));
    goldenApple = loadImage('images/goldenApple.png');
    sounds = {
        healthy: loadSound('images/pop.mp3'),
        hurt: loadSound('images/loose.mp3'),
        over: loadSound('images/fail.mp3'),
        special: loadSound('images/specialModeSound.mp3'),
        music: loadSound('images/specialModeMusic.mp3')
    };
}

function setup() {
    pixelDensity(1);
    createCanvas(WIDTH, HEIGHT).parent('gameCanvas');
    reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    ui = Object.fromEntries([
        'homeView', 'gameView', 'brandLink', 'playButton', 'keyboardButton', 'howButton', 'howDialog', 'closeHow',
        'pauseButton', 'homeButton', 'overHomeButton', 'cameraButton', 'cameraStatus',
        'bellyTrack', 'bellyFill', 'bellyValue', 'powerTrack', 'powerFill', 'powerValue',
        'score', 'plateCount', 'plateProgress', 'levelTitle', 'trainerText',
        'gameOverContainer', 'finalScoreMessage', 'finalScore', 'highScore', 'restartButton',
        'soundSettingsButton', 'soundSettingsPanel', 'musicToggle', 'musicVolume', 'musicVolumeOut',
        'sfxToggle', 'sfxVolume', 'sfxVolumeOut', 'muteAllButton'
    ].map(id => [id, document.getElementById(id)]));
    try {
        const saved = Number(localStorage.getItem('highScore'));
        if (Number.isFinite(saved) && saved > 0) highScore = Math.floor(saved);
    } catch (_) { /* O armazenamento pode estar indisponível. */ }
    loadSoundSettings();
    setupSoundSettingsUi();
    applySoundVolumes();
    game = new FoodGame(Math.random, handleGameEvent);
    ui.playButton.addEventListener('click', () => enterGame(false));
    ui.keyboardButton.addEventListener('click', () => enterGame(true));
    ui.howButton.addEventListener('click', () => ui.howDialog.showModal());
    ui.closeHow.addEventListener('click', () => ui.howDialog.close());
    ui.brandLink.addEventListener('click', event => { event.preventDefault(); goHome(); });
    ui.homeButton.addEventListener('click', goHome);
    ui.overHomeButton.addEventListener('click', goHome);
    ui.cameraButton.addEventListener('click', startCamera);
    ui.pauseButton.addEventListener('click', togglePause);
    ui.restartButton.addEventListener('click', restartGame);
    window.addEventListener('pagehide', () => {
        stopBgMusic();
        stopCamera();
    });
    window.addEventListener('keydown', event => {
        const key = event.key.toLowerCase();
        if (key === 'escape' && ui.soundSettingsPanel && !ui.soundSettingsPanel.hidden) {
            toggleSoundSettings(false);
            ui.soundSettingsButton.focus();
            return;
        }
        if (inGame && keyboardMode && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(key)) {
            event.preventDefault();
            heldKeys.add(key);
        }
        if (inGame && !paused && keyboardMode && (key === ' ' || key === 'e')) {
            event.preventDefault();
            if (game.state === 'playing' && game.powerReady) {
                keyboardArmsFlashUntil = performance.now() + 900;
                game.activateSpecial('arms');
            }
        }
    });
    window.addEventListener('keyup', event => heldKeys.delete(event.key.toLowerCase()));
    window.addEventListener('blur', () => heldKeys.clear());
    noLoop();
    syncHud();
}

function enterGame(useKeyboard) {
    inGame = true;
    keyboardMode = useKeyboard;
    if (typeof userStartAudio === 'function') {
        Promise.resolve(userStartAudio()).then(() => syncAudioState()).catch(() => {});
    }
    keyboardPose = { x: WIDTH / 2, y: 175 };
    keyboardVelocityX = 0;
    resetVisualState();
    ui.homeView.hidden = true;
    ui.gameView.hidden = false;
    loop();
    if (useKeyboard) {
        ui.pauseButton.disabled = false;
        ui.cameraStatus.textContent = 'Setas/WASD para mover · Espaço/E ativa o poder quando cheio.';
    } else startCamera();
    syncHud();
}

async function startCamera() {
    if (cameraState === 'loading' || cameraState === 'ready') return;
    const request = ++cameraRequest;
    cameraState = 'loading';
    ui.cameraButton.hidden = true;
    ui.cameraStatus.textContent = 'A iniciar a câmara e o modelo MoveNet…';
    try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('A câmara requer localhost ou HTTPS.');
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: WIDTH, height: HEIGHT }, audio: false });
        if (request !== cameraRequest) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }
        camera = document.createElement('video');
        camera.width = WIDTH;
        camera.height = HEIGHT;
        camera.muted = true;
        camera.playsInline = true;
        camera.srcObject = stream;
        await camera.play();
        if (request !== cameraRequest) return;
        detector = ml5.bodyPose('MoveNet');
        await detector.ready;
        if (request !== cameraRequest) return;
        cameraState = 'ready';
        ui.pauseButton.disabled = false;
        ui.cameraStatus.textContent = 'Fica de pé na zona iluminada durante três segundos.';
        detectNext(++detectionGeneration);
    } catch (error) {
        if (request !== cameraRequest) return;
        stopCamera();
        cameraState = 'error';
        ui.cameraButton.hidden = false;
        ui.cameraStatus.textContent = 'Não foi possível iniciar a câmara ou o modelo. Verifica a permissão e a ligação à Internet.';
        console.error('Câmara ou modelo indisponível', error);
    }
}

function stopCamera() {
    cameraRequest++;
    detectionGeneration++;
    clearTimeout(detectionTimer);
    detectionTimer = null;
    if (camera?.srcObject) camera.srcObject.getTracks().forEach(track => track.stop());
    detector = null;
    camera = null;
    pose = null;
    bodyData = null;
    smoothBody = null;
    lastPoseAt = 0;
}

async function detectNext(generation) {
    if (generation !== detectionGeneration || !detector || !camera) return;
    try {
        const results = await detector.detect(camera);
        if (generation !== detectionGeneration) return;
        receivePoses(results);
        detectionTimer = setTimeout(() => detectNext(generation), 66);
    } catch (error) {
        if (generation !== detectionGeneration) return;
        stopCamera();
        cameraState = 'error';
        ui.cameraButton.hidden = false;
        ui.pauseButton.disabled = true;
        ui.cameraStatus.textContent = 'A deteção parou. Tenta iniciar a câmara novamente.';
        console.error('Falha na deteção', error);
    }
}

function findKeypoint(points, snakeName, camelName, minConf = 0.25) {
    const pt = points?.find(point => point.name === snakeName || point.name === camelName);
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
    const confidence = pt.confidence ?? pt.score ?? 1;
    if (confidence < minConf) return null;
    return { x: WIDTH - pt.x, y: pt.y, rawX: pt.x, rawY: pt.y, confidence };
}

function midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function receivePoses(results) {
    const points = results?.[0]?.keypoints;
    const nose = findKeypoint(points, 'nose', 'nose', 0.3);
    if (!nose) {
        pose = null;
        bodyData = null;
        return;
    }

    const leftShoulder = findKeypoint(points, 'left_shoulder', 'leftShoulder', 0.25);
    const rightShoulder = findKeypoint(points, 'right_shoulder', 'rightShoulder', 0.25);
    const leftHip = findKeypoint(points, 'left_hip', 'leftHip', 0.22);
    const rightHip = findKeypoint(points, 'right_hip', 'rightHip', 0.22);
    const leftElbow = findKeypoint(points, 'left_elbow', 'leftElbow', 0.25);
    const rightElbow = findKeypoint(points, 'right_elbow', 'rightElbow', 0.25);
    const leftWrist = findKeypoint(points, 'left_wrist', 'leftWrist', 0.25);
    const rightWrist = findKeypoint(points, 'right_wrist', 'rightWrist', 0.25);

    const hasShoulders = Boolean(leftShoulder && rightShoulder);
    const hasHips = Boolean(leftHip && rightHip);

    let torsoX = nose.x;
    let torsoY = clamp(nose.y + 135, 110, HEIGHT - 35);
    let shoulderWidth = 115;
    let torsoHeight = 135;
    let torsoAngle = 0;

    if (hasShoulders) {
        const shoulderMid = midpoint(leftShoulder, rightShoulder);
        const rawWidth = Math.hypot(rightShoulder.x - leftShoulder.x, rightShoulder.y - leftShoulder.y);
        shoulderWidth = clamp(rawWidth, 64, 240);

        // Sort shoulders visually left-to-right (after mirroring) so tilt stays upright
        const visualLeft = leftShoulder.x <= rightShoulder.x ? leftShoulder : rightShoulder;
        const visualRight = leftShoulder.x <= rightShoulder.x ? rightShoulder : leftShoulder;

        if (hasHips) {
            const hipMid = midpoint(leftHip, rightHip);
            const rawHeight = Math.hypot(hipMid.x - shoulderMid.x, hipMid.y - shoulderMid.y);
            torsoHeight = clamp(rawHeight, 76, 260);
            torsoX = lerp(shoulderMid.x, hipMid.x, 0.56);
            torsoY = lerp(shoulderMid.y, hipMid.y, 0.56);
            const spineTilt = Math.atan2(hipMid.y - shoulderMid.y, hipMid.x - shoulderMid.x) - HALF_PI;
            torsoAngle = clamp(spineTilt, -0.45, 0.45);
        } else {
            torsoHeight = clamp(shoulderWidth * 1.38, 86, 230);
            torsoX = shoulderMid.x;
            torsoY = shoulderMid.y + torsoHeight * 0.58;
            const shoulderTilt = Math.atan2(visualRight.y - visualLeft.y, visualRight.x - visualLeft.x);
            torsoAngle = clamp(shoulderTilt, -0.35, 0.35);
        }
    }

    const leftArmUp = Boolean(
        leftShoulder && (
            (leftWrist && leftWrist.rawY < leftShoulder.rawY - 18) ||
            (!leftWrist && leftElbow && leftElbow.rawY < leftShoulder.rawY - 10)
        )
    );
    const rightArmUp = Boolean(
        rightShoulder && (
            (rightWrist && rightWrist.rawY < rightShoulder.rawY - 18) ||
            (!rightWrist && rightElbow && rightElbow.rawY < rightShoulder.rawY - 10)
        )
    );

    pose = { x: nose.x, y: nose.y };
    bodyData = {
        nose,
        leftShoulder, rightShoulder,
        leftHip, rightHip,
        leftElbow, rightElbow,
        leftWrist, rightWrist,
        hasShoulders,
        hasHips,
        torsoX,
        torsoY: clamp(torsoY, 70, HEIGHT - 20),
        shoulderWidth,
        torsoHeight,
        torsoAngle,
        leftArmUp,
        rightArmUp,
        armsRaised: leftArmUp && rightArmUp
    };
    lastPoseAt = performance.now();
}

function getKeyboardBody(dt, now) {
    if (!paused) {
        const moveX = Number(heldKeys.has('arrowright') || heldKeys.has('d')) - Number(heldKeys.has('arrowleft') || heldKeys.has('a'));
        const moveY = Number(heldKeys.has('arrowdown') || heldKeys.has('s')) - Number(heldKeys.has('arrowup') || heldKeys.has('w'));
        const step = dt * 260;
        keyboardPose.x = clamp(keyboardPose.x + step * moveX, 32, WIDTH - 32);
        keyboardPose.y = clamp(keyboardPose.y + step * moveY, 38, HEIGHT - 170);
        keyboardVelocityX = lerp(keyboardVelocityX, moveX, Math.min(1, dt * 10));
    }
    const cx = keyboardPose.x;
    const ny = keyboardPose.y;
    const armsUp = now < keyboardArmsFlashUntil || game.specialLeft > 0;
    const shoulderY = ny + 48;
    const hipY = ny + 148;
    return {
        nose: { x: cx, y: ny },
        leftShoulder: { x: cx - 48, y: shoulderY },
        rightShoulder: { x: cx + 48, y: shoulderY },
        leftHip: { x: cx - 38, y: hipY },
        rightHip: { x: cx + 38, y: hipY },
        leftElbow: { x: cx - (armsUp ? 72 : 64), y: armsUp ? shoulderY - 28 : shoulderY + 42 },
        rightElbow: { x: cx + (armsUp ? 72 : 64), y: armsUp ? shoulderY - 28 : shoulderY + 42 },
        leftWrist: { x: cx - (armsUp ? 62 : 70), y: armsUp ? shoulderY - 72 : shoulderY + 84 },
        rightWrist: { x: cx + (armsUp ? 62 : 70), y: armsUp ? shoulderY - 72 : shoulderY + 84 },
        hasShoulders: true,
        hasHips: true,
        torsoX: cx,
        torsoY: ny + 104,
        shoulderWidth: 96,
        torsoHeight: 100,
        torsoAngle: clamp(keyboardVelocityX * 0.14, -0.25, 0.25),
        leftArmUp: armsUp,
        rightArmUp: armsUp,
        armsRaised: armsUp
    };
}

function updateSmoothBody(target, dt) {
    if (!target) {
        smoothBody = null;
        return null;
    }
    if (!smoothBody) {
        smoothBody = { ...target };
    } else {
        const a = Math.min(1, dt * 12);
        smoothBody.torsoX = lerp(smoothBody.torsoX, target.torsoX, a);
        smoothBody.torsoY = lerp(smoothBody.torsoY, target.torsoY, a);
        smoothBody.shoulderWidth = lerp(smoothBody.shoulderWidth, target.shoulderWidth, a);
        smoothBody.torsoHeight = lerp(smoothBody.torsoHeight, target.torsoHeight, a);
        smoothBody.torsoAngle = lerp(smoothBody.torsoAngle, target.torsoAngle, a);
        smoothBody.nose = target.nose;
        smoothBody.leftShoulder = target.leftShoulder;
        smoothBody.rightShoulder = target.rightShoulder;
        smoothBody.leftHip = target.leftHip;
        smoothBody.rightHip = target.rightHip;
        smoothBody.leftElbow = target.leftElbow;
        smoothBody.rightElbow = target.rightElbow;
        smoothBody.leftWrist = target.leftWrist;
        smoothBody.rightWrist = target.rightWrist;
        smoothBody.hasShoulders = target.hasShoulders;
        smoothBody.hasHips = target.hasHips;
        smoothBody.leftArmUp = target.leftArmUp;
        smoothBody.rightArmUp = target.rightArmUp;
        smoothBody.armsRaised = target.armsRaised;
    }
    lastBellyAnchor = {
        x: smoothBody.torsoX,
        y: smoothBody.torsoY,
        w: smoothBody.shoulderWidth,
        h: smoothBody.torsoHeight,
        angle: smoothBody.torsoAngle
    };
    return smoothBody;
}

function draw() {
    if (!inGame) return;
    const now = performance.now();
    const dt = Math.min(deltaTime / 1000, 0.05);

    push();
    if (shakeUntil > now && !reducedMotion) {
        const intensity = ((shakeUntil - now) / 450) * 10;
        translate((Math.random() - 0.5) * 2 * intensity, (Math.random() - 0.5) * 2 * intensity);
    }

    background(77, 29, 65);
    if (keyboardMode) {
        drawArcadeGrid();
    } else if (camera && camera.readyState >= 2) {
        push();
        translate(WIDTH, 0);
        scale(-1, 1);
        drawingContext.drawImage(camera, 0, 0, WIDTH, HEIGHT);
        pop();
    } else {
        drawCentered('Food Catcher · RA', HEIGHT / 2 - 18, '#ffd4e9');
        drawCentered('A aguardar a câmara…', HEIGHT / 2 + 22, '#fff1c8', 17);
    }

    const activeRawBody = keyboardMode
        ? getKeyboardBody(dt, now)
        : (bodyData && now - lastPoseAt < 700 ? bodyData : null);
    const activeBody = updateSmoothBody(activeRawBody, dt);
    const activePose = activeBody ? activeBody.nose : null;

    if (keyboardMode && activeBody) {
        drawKeyboardAvatar(activeBody, now);
    }

    // Update spring animation for balloon belly
    const targetBelly = game.burst ? 0 : game.bellyRatio;
    visualBelly = lerp(visualBelly, targetBelly, Math.min(1, dt * 8));
    if (visualBelly < 0.005 && targetBelly === 0) visualBelly = 0;
    const springForce = -bellyBounce * 130 - bellyBounceVel * 11;
    bellyBounceVel += springForce * dt;
    bellyBounce += bellyBounceVel * dt;

    if (!paused) {
        updateEffects(dt);
    }

    if (hudGlowUntil > 0 && now >= hudGlowUntil) {
        hudGlowUntil = 0;
        ui.bellyFill.classList.remove('glowing');
    }

    if (paused) {
        if (activeBody) {
            drawBodyMarkers(activeBody, now, false);
            if (visualBelly > 0.01) drawBalloonBelly(activeBody, visualBelly, now);
        }
        drawParticles();
        drawCentered('Em pausa', HEIGHT / 2);
        pop();
        return;
    }

    if (game.state === 'ready' && (keyboardMode || cameraState === 'ready')) {
        if (activeBody) {
            drawBodyMarkers(activeBody, now, true);
        }
        const inside = activePose && activePose.x > START_ZONE.x && activePose.x < START_ZONE.x + START_ZONE.w
            && activePose.y > START_ZONE.y && activePose.y < START_ZONE.y + START_ZONE.h;
        if (inside) {
            if (countdownStart === null) countdownStart = now;
            if (now - countdownStart >= 3000) {
                game.start();
                countdownStart = null;
                flash('Começa! Bom apetite ✦', 1000);
            }
        } else countdownStart = null;
        if (game.state === 'ready') {
            drawStartZone(activeBody);
            if (activePose) drawNoseReticle(activePose, now, 0);
            if (countdownStart !== null) {
                drawCentered(String(Math.max(1, Math.ceil((3000 - (now - countdownStart)) / 1000))), HEIGHT / 2, '#fff1bd', 56);
            }
        }
    }

    if (game.state === 'playing') {
        if (activeBody) {
            drawBodyMarkers(activeBody, now, false);
            if (visualBelly > 0.01 || game.specialLeft > 0) {
                drawBalloonBelly(activeBody, visualBelly, now);
            }
        }

        if (activePose) {
            game.tick(dt, activePose, WIDTH, HEIGHT);
            updateArmPowerGesture(activeBody, now);
        } else {
            armHoldStart = null;
        }

        for (const food of game.foods) {
            const img = food.type === 'special' ? goldenApple
                : (food.type === 'healthy' ? healthyImages : extraImages)[food.variant];
            if (food.type === 'special') {
                push();
                drawingContext.save();
                drawingContext.shadowColor = '#ffe070';
                drawingContext.shadowBlur = 16;
                image(img, food.x, food.y, food.size, food.size);
                drawingContext.restore();
                pop();
            } else {
                image(img, food.x, food.y, food.size, food.size);
            }
        }

        if (activePose) {
            const armProgress = armHoldStart ? clamp((now - armHoldStart) / ARM_HOLD_MS, 0, 1) : 0;
            drawNoseReticle(activePose, now, armProgress);
        } else {
            drawCentered('Volta à vista da câmara', HEIGHT / 2, '#fff1c8', 24);
        }

        if (game.specialLeft > 0) {
            drawCentered('★ Chuva dourada · ' + Math.ceil(game.specialLeft) + 's ★', 32, '#ffe070', 22);
        } else if (armHoldStart && game.powerReady) {
            drawCentered('Mantém os braços levantados!', 32, '#fff1bd', 20);
        } else if (!keyboardMode && activeBody && !activeBody.hasHips && visualBelly > 0.01) {
            drawHintPill('Afasta-te um pouco para ver o corpo inteiro', HEIGHT - 20);
        }

        syncPowerHud();
    }

    if (game.state === 'over') {
        if (pendingGameOverAt > 0 && now >= pendingGameOverAt) {
            pendingGameOverAt = 0;
            showGameOverModal();
        }
    }

    drawParticles();

    if (celebrationUntil > now) {
        drawCelebrationBanner(celebrationUntil - now);
    } else if (flashUntil > now) {
        drawCentered(flashText, 64, '#fff1c8', 23);
    } else if (ui.trainerText.textContent) {
        ui.trainerText.textContent = '';
    }

    pop();
}

function drawArcadeGrid() {
    push();
    stroke(255, 157, 205, 35);
    strokeWeight(1);
    for (let x = 0; x < WIDTH; x += 32) line(x, 0, x, HEIGHT);
    for (let y = 0; y < HEIGHT; y += 32) line(0, y, WIDTH, y);
    pop();
}

function drawKeyboardAvatar(body, now) {
    const { nose, leftShoulder, rightShoulder, leftHip, rightHip, leftElbow, rightElbow, leftWrist, rightWrist } = body;
    push();
    stroke(255, 224, 242, 130);
    strokeWeight(10);
    strokeCap(ROUND);
    // Arms
    line(leftShoulder.x, leftShoulder.y, leftElbow.x, leftElbow.y);
    line(leftElbow.x, leftElbow.y, leftWrist.x, leftWrist.y);
    line(rightShoulder.x, rightShoulder.y, rightElbow.x, rightElbow.y);
    line(rightElbow.x, rightElbow.y, rightWrist.x, rightWrist.y);

    // Torso
    stroke(72, 22, 61, 180);
    strokeWeight(3);
    fill(255, 184, 218, 92);
    beginShape();
    vertex(leftShoulder.x, leftShoulder.y - 6);
    vertex(rightShoulder.x, rightShoulder.y - 6);
    vertex(rightHip.x, rightHip.y + 8);
    vertex(leftHip.x, leftHip.y + 8);
    endShape(CLOSE);

    // Head
    fill(255, 219, 236, 120);
    circle(nose.x, nose.y - 6, 56);

    if (body.armsRaised) {
        drawStarShape(leftWrist.x, leftWrist.y, 12, 5, '#ffe070', '#48163d', now * 0.005);
        drawStarShape(rightWrist.x, rightWrist.y, 12, 5, '#ffe070', '#48163d', -now * 0.005);
    }
    pop();
}

function drawBodyMarkers(body, now, showGuide) {
    push();
    if (showGuide && body.hasShoulders) {
        stroke(255, 241, 189, 125);
        strokeWeight(2);
        drawingContext.setLineDash([6, 6]);
        line(body.leftShoulder.x, body.leftShoulder.y, body.rightShoulder.x, body.rightShoulder.y);
        if (body.hasHips) {
            line(body.rightShoulder.x, body.rightShoulder.y, body.rightHip.x, body.rightHip.y);
            line(body.rightHip.x, body.rightHip.y, body.leftHip.x, body.leftHip.y);
            line(body.leftHip.x, body.leftHip.y, body.leftShoulder.x, body.leftShoulder.y);
        }
        drawingContext.setLineDash([]);
    }

    const joints = [body.leftShoulder, body.rightShoulder, body.leftHip, body.rightHip].filter(Boolean);
    for (const pt of joints) {
        stroke(72, 22, 61, 160);
        strokeWeight(2);
        fill(255, 243, 216, 175);
        circle(pt.x, pt.y, showGuide ? 11 : 7);
    }

    // Highlight raised wrists when player lifts arms
    if (body.leftArmUp && body.leftWrist) {
        drawStarShape(body.leftWrist.x, body.leftWrist.y, 13, 6, '#ffe070', '#48163d', now * 0.006);
    }
    if (body.rightArmUp && body.rightWrist) {
        drawStarShape(body.rightWrist.x, body.rightWrist.y, 13, 6, '#ffe070', '#48163d', -now * 0.006);
    }
    pop();
}

function drawBalloonBelly(body, ratio, now) {
    const ctx = drawingContext;
    const isDanger = ratio >= 0.72;
    const isGlowing = bellyGlowUntil > now;
    const isGolden = game.specialLeft > 0;

    // Gentle breathing + faster wobble near bursting
    const breathSpeed = isDanger ? 9.5 : 3.6;
    const breath = Math.sin(now * 0.001 * breathSpeed) * (isDanger ? 0.045 : 0.025);
    const dangerShakeX = isDanger && !reducedMotion ? Math.sin(now * 0.045) * 3.5 : 0;
    const scaleBoost = 1 + bellyBounce + breath;

    const w = clamp(body.shoulderWidth * (0.64 + ratio * 0.92), 54, 290) * scaleBoost;
    const h = clamp(body.torsoHeight * (0.56 + ratio * 0.62), 48, 250) * (1 - bellyBounce * 0.35 + breath * 0.8);

    ctx.save();
    ctx.translate(body.torsoX + dangerShakeX, body.torsoY);
    ctx.rotate(body.torsoAngle);

    // Golden aura during special mode
    if (isGolden) {
        const gGrad = ctx.createRadialGradient(0, 0, Math.min(w, h) * 0.15, 0, 0, Math.max(w, h) * 0.85);
        gGrad.addColorStop(0, 'rgba(255, 224, 112, 0.42)');
        gGrad.addColorStop(0.65, 'rgba(255, 241, 189, 0.16)');
        gGrad.addColorStop(1, 'rgba(255, 224, 112, 0)');
        ctx.fillStyle = gGrad;
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(w, 120) * 0.85, Math.max(h, 120) * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    if (ratio <= 0.01) {
        ctx.restore();
        return;
    }

    // Drop shadow directly on torso
    ctx.fillStyle = 'rgba(72, 22, 61, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.08 + 7, w * 0.51, h * 0.49, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glowing halo when shrinking from healthy/varied foods
    if (isGlowing) {
        const pulse = (bellyGlowUntil - now) / (bellyGlowStrong ? 900 : 650);
        const haloRadius = Math.max(w, h) * (0.68 + (1 - clamp(pulse, 0, 1)) * 0.18);
        const aura = ctx.createRadialGradient(0, 0, Math.min(w, h) * 0.3, 0, 0, haloRadius);
        aura.addColorStop(0, `rgba(140, 245, 181, ${0.58 * clamp(pulse, 0, 1)})`);
        aura.addColorStop(0.55, `rgba(255, 241, 189, ${0.42 * clamp(pulse, 0, 1)})`);
        aura.addColorStop(1, 'rgba(140, 245, 181, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.ellipse(0, 0, haloRadius, haloRadius * 0.92, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    // Danger aura near max
    if (isDanger) {
        const warnPulse = 0.4 + 0.35 * Math.sin(now * 0.014);
        const warnGrad = ctx.createRadialGradient(0, 0, Math.min(w, h) * 0.35, 0, 0, Math.max(w, h) * 0.78);
        warnGrad.addColorStop(0, `rgba(255, 71, 111, ${warnPulse * 0.55})`);
        warnGrad.addColorStop(1, 'rgba(255, 71, 111, 0)');
        ctx.fillStyle = warnGrad;
        ctx.beginPath();
        ctx.ellipse(0, 0, w * 0.72, h * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    // Balloon body gradient matching pink donut icing palette
    const grad = ctx.createRadialGradient(-w * 0.18, -h * 0.22, w * 0.06, 0, 0, Math.max(w, h) * 0.58);
    if (isDanger) {
        grad.addColorStop(0, '#ffe8f2');
        grad.addColorStop(0.28, '#ff8cb8');
        grad.addColorStop(0.68, '#ff477e');
        grad.addColorStop(1, '#b81d5e');
    } else if (isGlowing) {
        grad.addColorStop(0, '#f3fff6');
        grad.addColorStop(0.32, '#ffd6ec');
        grad.addColorStop(0.7, '#f868a8');
        grad.addColorStop(1, '#c62b72');
    } else {
        grad.addColorStop(0, '#ffe2f2');
        grad.addColorStop(0.28, '#ff9ccc');
        grad.addColorStop(0.66, '#f85b9d');
        grad.addColorStop(1, '#c62b72');
    }

    // Slightly plumper lower curve for cartoon balloon belly silhouette
    const rx = w * 0.5;
    const ry = h * 0.5;
    const traceBellyPath = () => {
        ctx.beginPath();
        ctx.moveTo(0, -ry);
        ctx.bezierCurveTo(rx * 0.85, -ry, rx * 1.08, -ry * 0.2, rx * 1.0, ry * 0.3);
        ctx.bezierCurveTo(rx * 0.92, ry * 0.92, rx * 0.48, ry * 1.04, 0, ry * 1.02);
        ctx.bezierCurveTo(-rx * 0.48, ry * 1.04, -rx * 0.92, ry * 0.92, -rx * 1.0, ry * 0.3);
        ctx.bezierCurveTo(-rx * 1.08, -ry * 0.2, -rx * 0.85, -ry, 0, -ry);
        ctx.closePath();
    };

    traceBellyPath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Inner bright rim and soft bottom shadow crescent clipped to balloon
    ctx.save();
    traceBellyPath();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 243, 216, 0.55)';
    ctx.lineWidth = 7;
    ctx.stroke();

    ctx.fillStyle = 'rgba(130, 22, 76, 0.2)';
    ctx.beginPath();
    ctx.ellipse(0, ry * 0.72, rx * 0.98, ry * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Thick arcade plum outline around the full balloon silhouette
    traceBellyPath();
    ctx.strokeStyle = '#48163d';
    ctx.lineWidth = isDanger ? 5 : 4.2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Glossy donut-style specular shine (top left)
    ctx.save();
    ctx.translate(-rx * 0.36, -ry * 0.36);
    ctx.rotate(-0.55);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(8, rx * 0.25), Math.max(4, ry * 0.11), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.arc(-rx * 0.16, -ry * 0.58, Math.max(3, rx * 0.055), 0, Math.PI * 2);
    ctx.fill();

    // Cute cartoon belly button
    ctx.strokeStyle = '#8b1f56';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, ry * 0.34, Math.max(4, rx * 0.09), 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    // Small pressure arc lines when >= 50%
    if (ratio >= 0.5) {
        ctx.strokeStyle = isDanger ? '#fff1bd' : '#ffe2f2';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, rx * 1.12, -0.35, 0.2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, rx * 1.12, Math.PI - 0.2, Math.PI + 0.35);
        ctx.stroke();
    }

    // Retro percent pill on top-right when inflated
    if (ratio >= 0.25) {
        const pct = Math.round(game.bellyRatio * 100) + '%';
        ctx.font = '900 12px "Trebuchet MS", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const badgeX = rx * 0.68;
        const badgeY = -ry * 0.66;
        ctx.fillStyle = isDanger ? '#ff2e4c' : '#fff3d8';
        ctx.strokeStyle = '#48163d';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(badgeX - 22, badgeY - 11, 44, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isDanger ? '#fff3d8' : '#48163d';
        ctx.fillText(pct, badgeX, badgeY + 0.5);
    }

    ctx.restore();
}

function drawNoseReticle(pt, now, armProgress) {
    push();
    const isGolden = game.specialLeft > 0;
    stroke(isGolden ? '#ffe070' : '#48163d');
    strokeWeight(2.5);
    fill(isGolden ? '#fff6bd' : '#ffd7eb');
    circle(pt.x, pt.y, isGolden ? 18 : 14);
    noStroke();
    fill('#48163d');
    circle(pt.x, pt.y, 4);

    if (armProgress > 0) {
        noFill();
        stroke('#ffe070');
        strokeWeight(4.5);
        arc(pt.x, pt.y, 38, 38, -HALF_PI, -HALF_PI + armProgress * TWO_PI);
    }
    pop();
}

function drawStartZone(body) {
    push();
    fill(255, 143, 199, 78);
    stroke(255, 224, 242);
    strokeWeight(3);
    rect(START_ZONE.x, START_ZONE.y, START_ZONE.w, START_ZONE.h, 22);
    noStroke();
    fill('#fff3d8');
    textAlign(CENTER, CENTER);
    textSize(17);
    textStyle(BOLD);
    text(keyboardMode ? 'Fica nesta zona' : 'Fica de pé e alinha o nariz', WIDTH / 2, START_ZONE.y + 28);
    textSize(12);
    fill('#ffe2f2');
    const bodyLabel = keyboardMode
        ? 'Setas / WASD · Espaço ativa poder'
        : body?.hasHips ? 'Corpo inteiro detetado ✓'
        : body?.hasShoulders ? 'Ombros detetados (mostra as ancas para melhor RA)'
        : 'Mostra nariz, ombros e ancas';
    text(bodyLabel, WIDTH / 2, START_ZONE.y + START_ZONE.h - 22);
    pop();
}

function drawHintPill(label, y) {
    push();
    textSize(12);
    textStyle(BOLD);
    const padX = 14;
    const tw = textWidth(label) + padX * 2;
    fill(72, 22, 61, 210);
    stroke('#ffe2f2');
    strokeWeight(1.5);
    rectMode(CENTER);
    rect(WIDTH / 2, y, tw, 26, 13);
    noStroke();
    fill('#fff3d8');
    textAlign(CENTER, CENTER);
    text(label, WIDTH / 2, y + 0.5);
    pop();
}

function drawCelebrationBanner(remainingMs) {
    const progress = 1 - clamp(remainingMs / 1600, 0, 1);
    const scaleVal = progress < 0.18 ? lerp(0.5, 1.15, progress / 0.18) : lerp(1.15, 1.0, Math.min(1, (progress - 0.18) / 0.25));
    const alphaVal = progress > 0.75 ? lerp(255, 0, (progress - 0.75) / 0.25) : 255;
    push();
    translate(WIDTH / 2, HEIGHT / 2 - 40);
    scale(scaleVal);
    textAlign(CENTER, CENTER);
    textStyle(BOLD);
    textSize(30);
    stroke(72, 22, 61, alphaVal);
    strokeWeight(7);
    fill(255, 241, 189, alphaVal);
    text('★ PRATO EQUILIBRADO! +4 ★', 0, 0);
    pop();
}

function drawCentered(label, y, color = '#ffffff', size = 28) {
    push();
    stroke(72, 22, 61);
    strokeWeight(5);
    fill(color);
    textAlign(CENTER, CENTER);
    textStyle(BOLD);
    textSize(size);
    text(label, WIDTH / 2, y);
    pop();
}

function drawStarShape(x, y, outerR, innerR, fillColor, strokeColor, rot = 0) {
    push();
    translate(x, y);
    rotate(rot);
    if (strokeColor) {
        stroke(strokeColor);
        strokeWeight(2);
    } else noStroke();
    fill(fillColor);
    beginShape();
    for (let i = 0; i < 10; i++) {
        const angle = -HALF_PI + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? outerR : innerR;
        vertex(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    endShape(CLOSE);
    pop();
}

function spawnBellyGlow(x, y, strong) {
    const count = reducedMotion ? 6 : (strong ? 22 : 12);
    const colors = ['#8cf5b5', '#fff1bd', '#ffffff', '#ff9ccc'];
    shockwaves.push({
        x, y, r: 30, maxR: strong ? 150 : 105,
        life: 0, maxLife: 0.55,
        color: strong ? '#8cf5b5' : '#fff1bd',
        lineWidth: strong ? 6 : 4
    });
    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 45 + Math.random() * (strong ? 130 : 80);
        particles.push({
            kind: 'sparkle',
            x: x + Math.cos(angle) * 28,
            y: y + Math.sin(angle) * 22,
            vx: Math.cos(angle) * speed * 0.65,
            vy: Math.sin(angle) * speed * 0.55 - 55,
            gravity: -25,
            size: (strong ? 10 : 7) + Math.random() * 6,
            color: colors[i % colors.length],
            rotation: Math.random() * Math.PI,
            vRot: (Math.random() - 0.5) * 4,
            life: 0,
            maxLife: 0.55 + Math.random() * 0.35
        });
    }
}

function spawnPlateCelebration(x, y) {
    const count = reducedMotion ? 10 : 28;
    const starColors = ['#ffe070', '#fff1bd', '#ff9ccc', '#8cf5b5', '#64d8d0'];
    shockwaves.push({ x, y, r: 24, maxR: 220, life: 0, maxLife: 0.8, color: '#ffe070', lineWidth: 8 });
    for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 95 + Math.random() * 190;
        particles.push({
            kind: i % 3 === 0 ? 'confetti' : 'star',
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 65,
            gravity: 210,
            size: 11 + Math.random() * 9,
            color: starColors[i % starColors.length],
            rotation: Math.random() * Math.PI * 2,
            vRot: (Math.random() - 0.5) * 9,
            life: 0,
            maxLife: 1.0 + Math.random() * 0.65
        });
    }
}

function spawnPowerBurst(x, y) {
    const count = reducedMotion ? 10 : 24;
    shockwaves.push({ x, y, r: 20, maxR: 240, life: 0, maxLife: 0.7, color: '#ffe070', lineWidth: 7 });
    for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count;
        const speed = 110 + Math.random() * 160;
        particles.push({
            kind: 'star',
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 40,
            gravity: 130,
            size: 10 + Math.random() * 8,
            color: i % 2 === 0 ? '#ffe070' : '#fff3d8',
            rotation: Math.random() * Math.PI,
            vRot: (Math.random() - 0.5) * 8,
            life: 0,
            maxLife: 0.9 + Math.random() * 0.5
        });
    }
}

function spawnBellyBurst(x, y) {
    const confettiCount = reducedMotion ? 24 : 78;
    const starCount = reducedMotion ? 10 : 30;
    shockwaves.push({ x, y, r: 18, maxR: 260, life: 0, maxLife: 0.65, color: '#fff3d8', lineWidth: 10 });
    shockwaves.push({ x, y, r: 10, maxR: 190, life: 0, maxLife: 0.5, color: '#f85b9d', lineWidth: 8 });

    for (let i = 0; i < confettiCount; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 110 + Math.random() * 320;
        particles.push({
            kind: 'confetti',
            x: x + (Math.random() - 0.5) * 32,
            y: y + (Math.random() - 0.5) * 32,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 140,
            gravity: 310 + Math.random() * 120,
            size: 8 + Math.random() * 9,
            color: SPRINKLE_COLORS[i % SPRINKLE_COLORS.length],
            rotation: Math.random() * Math.PI * 2,
            vRot: (Math.random() - 0.5) * 14,
            wobble: Math.random() * Math.PI * 2,
            life: 0,
            maxLife: 1.8 + Math.random() * 1.4
        });
    }
    for (let i = 0; i < starCount; i++) {
        const angle = (Math.PI * 2 * i) / starCount + (Math.random() - 0.5) * 0.2;
        const speed = 130 + Math.random() * 250;
        particles.push({
            kind: 'star',
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 110,
            gravity: 240,
            size: 12 + Math.random() * 11,
            color: SPRINKLE_COLORS[i % SPRINKLE_COLORS.length],
            rotation: Math.random() * Math.PI * 2,
            vRot: (Math.random() - 0.5) * 10,
            life: 0,
            maxLife: 1.5 + Math.random() * 1.2
        });
    }
}

function updateEffects(dt) {
    for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.life += dt;
        if (sw.life >= sw.maxLife) shockwaves.splice(i, 1);
    }
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
            particles.splice(i, 1);
            continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.gravity * dt;
        p.vx *= 0.985;
        p.rotation += p.vRot * dt;
    }
}

function drawParticles() {
    const ctx = drawingContext;
    for (const sw of shockwaves) {
        const t = sw.life / sw.maxLife;
        const r = lerp(sw.r, sw.maxR, 1 - (1 - t) * (1 - t));
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = sw.lineWidth * (1 - t * 0.7);
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    for (const p of particles) {
        const t = p.life / p.maxLife;
        const alpha = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        if (p.kind === 'confetti') {
            const flip = Math.cos(p.life * 9 + (p.wobble || 0));
            ctx.fillStyle = p.color;
            ctx.strokeStyle = '#48163d';
            ctx.lineWidth = 1.6;
            ctx.fillRect(-p.size * 0.55, -p.size * 0.28 * flip, p.size * 1.1, Math.max(3, p.size * 0.56 * Math.abs(flip)));
            ctx.strokeRect(-p.size * 0.55, -p.size * 0.28 * flip, p.size * 1.1, Math.max(3, p.size * 0.56 * Math.abs(flip)));
        } else if (p.kind === 'sparkle') {
            const s = p.size * (1 - t * 0.4);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.moveTo(0, -s);
            ctx.quadraticCurveTo(0, 0, s, 0);
            ctx.quadraticCurveTo(0, 0, 0, s);
            ctx.quadraticCurveTo(0, 0, -s, 0);
            ctx.quadraticCurveTo(0, 0, 0, -s);
            ctx.closePath();
            ctx.fill();
        } else {
            ctx.fillStyle = p.color;
            ctx.strokeStyle = '#48163d';
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let i = 0; i < 10; i++) {
                const angle = -Math.PI / 2 + (i * Math.PI) / 5;
                const r = i % 2 === 0 ? p.size * 0.75 : p.size * 0.34;
                if (i === 0) ctx.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
                else ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    }
}

function updateArmPowerGesture(body, now) {
    if (!body || !game.powerReady || !body.armsRaised) {
        armHoldStart = null;
        return;
    }
    if (armHoldStart === null) armHoldStart = now;
    if (now - armHoldStart >= ARM_HOLD_MS) {
        armHoldStart = null;
        game.activateSpecial('arms');
    }
}

function flash(message, duration = 1800) {
    flashText = message;
    flashUntil = performance.now() + duration;
    ui.trainerText.textContent = message;
}

function loadSoundSettings() {
    try {
        const raw = localStorage.getItem('soundSettings');
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed.musicEnabled === 'boolean') soundSettings.musicEnabled = parsed.musicEnabled;
        if (typeof parsed.sfxEnabled === 'boolean') soundSettings.sfxEnabled = parsed.sfxEnabled;
        if (Number.isFinite(parsed.musicVolume)) soundSettings.musicVolume = clamp(parsed.musicVolume, 0, 1);
        if (Number.isFinite(parsed.sfxVolume)) soundSettings.sfxVolume = clamp(parsed.sfxVolume, 0, 1);
    } catch (_) { /* O armazenamento pode estar indisponível. */ }
}

function saveSoundSettings() {
    try {
        localStorage.setItem('soundSettings', JSON.stringify(soundSettings));
    } catch (_) { /* O armazenamento pode estar indisponível. */ }
}

function setupSoundSettingsUi() {
    if (!ui.soundSettingsButton || !ui.soundSettingsPanel) return;

    syncSoundSettingsUi();

    ui.soundSettingsButton.addEventListener('click', event => {
        event.stopPropagation();
        if (typeof userStartAudio === 'function') Promise.resolve(userStartAudio()).catch(() => {});
        const isOpen = !ui.soundSettingsPanel.hidden;
        toggleSoundSettings(!isOpen);
    });

    ui.soundSettingsPanel.addEventListener('click', event => event.stopPropagation());
    document.addEventListener('click', () => {
        if (!ui.soundSettingsPanel.hidden) toggleSoundSettings(false);
    });

    ui.musicToggle.addEventListener('change', () => {
        soundSettings.musicEnabled = ui.musicToggle.checked;
        saveSoundSettings();
        applySoundVolumes();
        syncAudioState();
        syncSoundSettingsUi();
    });

    ui.musicVolume.addEventListener('input', () => {
        soundSettings.musicVolume = Number(ui.musicVolume.value) / 100;
        if (soundSettings.musicVolume > 0 && !soundSettings.musicEnabled) soundSettings.musicEnabled = true;
        saveSoundSettings();
        applySoundVolumes();
        syncAudioState();
        syncSoundSettingsUi();
    });

    ui.sfxToggle.addEventListener('change', () => {
        soundSettings.sfxEnabled = ui.sfxToggle.checked;
        saveSoundSettings();
        applySoundVolumes();
        syncSoundSettingsUi();
    });

    ui.sfxVolume.addEventListener('input', () => {
        soundSettings.sfxVolume = Number(ui.sfxVolume.value) / 100;
        if (soundSettings.sfxVolume > 0 && !soundSettings.sfxEnabled) soundSettings.sfxEnabled = true;
        saveSoundSettings();
        applySoundVolumes();
        syncSoundSettingsUi();
    });

    ui.muteAllButton.addEventListener('click', () => {
        const allMuted = (!soundSettings.musicEnabled || soundSettings.musicVolume === 0)
            && (!soundSettings.sfxEnabled || soundSettings.sfxVolume === 0);
        if (allMuted) {
            soundSettings.musicEnabled = true;
            soundSettings.sfxEnabled = true;
            if (soundSettings.musicVolume === 0) soundSettings.musicVolume = 0.45;
            if (soundSettings.sfxVolume === 0) soundSettings.sfxVolume = 0.75;
        } else {
            soundSettings.musicEnabled = false;
            soundSettings.sfxEnabled = false;
        }
        saveSoundSettings();
        applySoundVolumes();
        syncAudioState();
        syncSoundSettingsUi();
    });
}

function toggleSoundSettings(open) {
    ui.soundSettingsPanel.hidden = !open;
    ui.soundSettingsButton.setAttribute('aria-expanded', String(open));
}

function syncSoundSettingsUi() {
    if (!ui.musicToggle) return;
    const musicPct = Math.round(soundSettings.musicVolume * 100);
    const sfxPct = Math.round(soundSettings.sfxVolume * 100);
    ui.musicToggle.checked = soundSettings.musicEnabled;
    ui.musicVolume.value = String(musicPct);
    ui.musicVolumeOut.textContent = musicPct + '%';
    ui.sfxToggle.checked = soundSettings.sfxEnabled;
    ui.sfxVolume.value = String(sfxPct);
    ui.sfxVolumeOut.textContent = sfxPct + '%';

    const allMuted = (!soundSettings.musicEnabled || soundSettings.musicVolume === 0)
        && (!soundSettings.sfxEnabled || soundSettings.sfxVolume === 0);
    ui.muteAllButton.textContent = allMuted ? 'Ativar som' : 'Silenciar tudo';
    ui.soundSettingsButton.classList.toggle('muted', allMuted);
}

function applySoundVolumes() {
    const sfxVol = soundSettings.sfxEnabled ? soundSettings.sfxVolume : 0;
    const musicVol = soundSettings.musicEnabled ? soundSettings.musicVolume : 0;
    ['healthy', 'hurt', 'over', 'special'].forEach(name => {
        if (sounds[name]?.setVolume) sounds[name].setVolume(sfxVol);
    });
    if (sounds.music?.setVolume) sounds.music.setVolume(musicVol * 0.65);
    if (bgmGainNode) {
        try {
            const ctx = getAudioContext();
            bgmGainNode.gain.setTargetAtTime(musicVol * 0.16, ctx.currentTime, 0.04);
        } catch (_) { /* Ignorar se AudioContext ainda não iniciou. */ }
    }
}

function playSound(name) {
    if (!soundSettings.sfxEnabled || soundSettings.sfxVolume <= 0) return;
    if (sounds[name] && typeof getAudioContext === 'function' && getAudioContext().state === 'running') {
        if (sounds[name].setVolume) sounds[name].setVolume(soundSettings.sfxVolume);
        sounds[name].play();
    }
}

// Upbeat pink-arcade chiptune loop (C major / F / G / Am)
const BGM_MELODY = [
    523.25, 659.25, 783.99, 659.25, 880.00, 783.99, 659.25, 587.33,
    523.25, 659.25, 783.99, 1046.50, 987.77, 880.00, 783.99, 0,
    698.46, 880.00, 1046.50, 880.00, 783.99, 698.46, 659.25, 587.33,
    783.99, 659.25, 587.33, 493.88, 523.25, 0, 659.25, 0
];
const BGM_BASS = [
    130.81, 0, 196.00, 0, 130.81, 0, 196.00, 0,
    130.81, 0, 196.00, 0, 164.81, 0, 196.00, 0,
    174.61, 0, 220.00, 0, 174.61, 0, 146.83, 0,
    196.00, 0, 146.83, 0, 130.81, 0, 196.00, 0
];

function startBgMusic() {
    if (bgmActive || !soundSettings.musicEnabled || soundSettings.musicVolume <= 0) return;
    if (typeof getAudioContext !== 'function') return;
    const ctx = getAudioContext();
    if (!ctx || ctx.state !== 'running') return;

    if (!bgmGainNode) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1850;
        bgmGainNode = ctx.createGain();
        bgmGainNode.gain.value = soundSettings.musicVolume * 0.16;
        bgmGainNode.connect(filter);
        filter.connect(ctx.destination);
    } else {
        bgmGainNode.gain.setTargetAtTime(soundSettings.musicVolume * 0.16, ctx.currentTime, 0.04);
    }

    bgmActive = true;
    scheduleNextBgmStep();
}

function scheduleNextBgmStep() {
    if (!bgmActive) return;
    if (!inGame || paused || game.state !== 'playing' || game.specialLeft > 0 || !soundSettings.musicEnabled || soundSettings.musicVolume <= 0) {
        stopBgMusic();
        return;
    }
    const ctx = typeof getAudioContext === 'function' ? getAudioContext() : null;
    if (!ctx || ctx.state !== 'running') {
        stopBgMusic();
        return;
    }

    const now = ctx.currentTime;
    const bpm = 124 + Math.min(game.level, 3) * 6;
    const stepSec = 60 / bpm / 2;
    const idx = bgmStep % BGM_MELODY.length;
    const leadFreq = BGM_MELODY[idx];
    const bassFreq = BGM_BASS[idx];

    if (leadFreq > 0) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = idx % 4 === 0 ? 'square' : 'triangle';
        osc.frequency.setValueAtTime(leadFreq, now);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.28, now + 0.015);
        env.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 0.88);
        osc.connect(env);
        env.connect(bgmGainNode);
        osc.start(now);
        osc.stop(now + stepSec * 0.92);
    }

    if (bassFreq > 0) {
        const bass = ctx.createOscillator();
        const env = ctx.createGain();
        bass.type = 'triangle';
        bass.frequency.setValueAtTime(bassFreq, now);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.42, now + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 1.4);
        bass.connect(env);
        env.connect(bgmGainNode);
        bass.start(now);
        bass.stop(now + stepSec * 1.45);
    }

    bgmStep = (bgmStep + 1) % BGM_MELODY.length;
    bgmTimer = setTimeout(scheduleNextBgmStep, stepSec * 1000);
}

function stopBgMusic() {
    bgmActive = false;
    clearTimeout(bgmTimer);
    bgmTimer = null;
}

function syncAudioState() {
    const canPlayMusic = inGame && !paused && game?.state === 'playing'
        && soundSettings.musicEnabled && soundSettings.musicVolume > 0;
    const audioRunning = typeof getAudioContext === 'function' && getAudioContext().state === 'running';

    if (!canPlayMusic || !audioRunning) {
        stopBgMusic();
        sounds.music?.stop();
        return;
    }

    if (game.specialLeft > 0) {
        stopBgMusic();
        if (sounds.music && !sounds.music.isPlaying()) {
            if (sounds.music.setVolume) sounds.music.setVolume(soundSettings.musicVolume * 0.65);
            sounds.music.loop();
        }
    } else {
        sounds.music?.stop();
        startBgMusic();
    }
}

function syncPowerHud() {
    const pct = Math.round(game.powerRatio * 100);
    ui.powerFill.style.width = pct + '%';
    ui.powerTrack.setAttribute('aria-valuenow', String(pct));
    if (game.specialLeft > 0) {
        ui.powerFill.classList.add('ready');
        ui.powerValue.classList.add('ready');
        ui.powerValue.textContent = Math.ceil(game.specialLeft) + 's';
    } else if (game.powerReady) {
        ui.powerFill.classList.add('ready');
        ui.powerValue.classList.add('ready');
        ui.powerValue.textContent = 'Pronto!';
    } else {
        ui.powerFill.classList.remove('ready');
        ui.powerValue.classList.remove('ready');
        ui.powerValue.textContent = pct + '%';
    }
}

function syncHud() {
    ui.score.textContent = 'Pontos: ' + game.score;
    ui.plateCount.textContent = 'Pratos: ' + game.platesCompleted;
    const bellyPct = Math.round(game.bellyRatio * 100);
    ui.bellyFill.style.width = bellyPct + '%';
    ui.bellyTrack.setAttribute('aria-valuenow', String(bellyPct));
    ui.bellyValue.textContent = bellyPct + '%';
    ui.bellyFill.classList.toggle('warning', game.bellyRatio >= 0.72);
    syncPowerHud();
    const level = FoodGame.LEVELS[game.level];
    ui.levelTitle.textContent = 'Nível ' + (game.level + 1) + ' · ' + level.name;
    ui.plateProgress.querySelectorAll('[data-group]').forEach(element => {
        element.classList.toggle('collected', game.plate.has(Number(element.dataset.group)));
    });
}

function showGameOverModal() {
    highScore = Math.max(highScore, game.score);
    try { localStorage.setItem('highScore', String(highScore)); } catch (_) { /* Sem armazenamento. */ }
    ui.finalScoreMessage.textContent = 'O balão rebentou!';
    ui.finalScore.textContent = 'Pontos: ' + game.score + ' · Pratos: ' + game.platesCompleted + ' · Nível ' + (game.level + 1);
    ui.highScore.textContent = 'Recorde: ' + highScore;
    ui.gameOverContainer.hidden = false;
    ui.restartButton.focus();
    ui.cameraStatus.textContent = 'A barriga-balão rebentou! Joga outra vez.';
}

function handleGameEvent(event, detail = {}) {
    const now = performance.now();
    if (event === 'start') {
        bgmStep = 0;
        ui.cameraStatus.textContent = keyboardMode
            ? 'Setas/WASD para mover · Espaço/E ativa o poder quando cheio.'
            : 'Desloca-te e usa o nariz! Levanta os braços para o poder.';
        syncAudioState();
    } else if (event === 'healthy') {
        playSound('healthy');
        if (detail.shrank > 0 || game.belly > 0) {
            bellyGlowStrong = Boolean(detail.isNewGroup);
            bellyGlowUntil = now + (detail.isNewGroup ? 900 : 650);
            bellyBounceVel = -1.6;
            hudGlowUntil = now + 500;
            ui.bellyFill.classList.add('glowing');
            spawnBellyGlow(lastBellyAnchor.x, lastBellyAnchor.y, Boolean(detail.isNewGroup));
            if (detail.isNewGroup) flash('Variado! Barriga mais leve ✨', 1100);
        }
        syncHud();
    } else if (event === 'hurt') {
        playSound('hurt');
        bellyBounce = 0.24;
        bellyBounceVel = 2.8;
        shakeUntil = now + 180;
        syncHud();
        if (game.belly < FoodGame.BELLY_MAX) {
            flash(game.bellyRatio >= 0.72 ? 'Quase a rebentar!' : 'A barriga cresceu!', 1300);
        }
    } else if (event === 'plate') {
        celebrationUntil = now + 1600;
        flashUntil = 0;
        bellyGlowStrong = true;
        bellyGlowUntil = now + 1000;
        hudGlowUntil = now + 700;
        ui.bellyFill.classList.add('glowing');
        spawnPlateCelebration(lastBellyAnchor.x, lastBellyAnchor.y);
        ui.trainerText.textContent = 'Prato equilibrado! +4';
        syncHud();
    } else if (event === 'levelUp') {
        syncHud();
        flash('Nível ' + (game.level + 1) + '!', 2200);
    } else if (event === 'special') {
        playSound('special');
        spawnPowerBurst(lastBellyAnchor.x, lastBellyAnchor.y);
        if (detail.shrank > 0) {
            bellyGlowStrong = true;
            bellyGlowUntil = now + 950;
        }
        syncAudioState();
        flash(detail.source === 'arms' ? 'Poder dos braços! Chuva dourada ★' : 'Maçã dourada! Chuva de saúde ★', 1700);
        syncHud();
    } else if (event === 'specialEnd') {
        syncAudioState();
        syncHud();
    } else if (event === 'burst') {
        stopBgMusic();
        sounds.music?.stop();
        playSound('healthy');
        playSound('over');
        celebrationUntil = 0;
        visualBelly = 0;
        shakeUntil = now + 480;
        spawnBellyBurst(lastBellyAnchor.x, lastBellyAnchor.y);
        syncHud();
        flash('POP! Confetes e estrelas!', 1300);
    } else if (event === 'over') {
        stopBgMusic();
        pendingGameOverAt = now + BURST_DELAY_MS;
        ui.cameraStatus.textContent = 'A barriga-balão rebentou em confetes!';
    }
}

function togglePause() {
    paused = !paused;
    countdownStart = null;
    armHoldStart = null;
    ui.pauseButton.textContent = paused ? 'Retomar' : 'Pausa';
    ui.cameraStatus.textContent = paused ? 'Jogo em pausa.' : keyboardMode
        ? 'Setas/WASD para mover · Espaço/E ativa o poder quando cheio.'
        : game.state === 'ready' ? 'Fica de pé na zona iluminada durante três segundos.'
        : 'Desloca-te e usa o nariz! Levanta os braços para o poder.';
    syncAudioState();
}

function resetVisualState() {
    paused = false;
    countdownStart = null;
    armHoldStart = null;
    flashUntil = 0;
    visualBelly = 0;
    bellyBounce = 0;
    bellyBounceVel = 0;
    bellyGlowUntil = 0;
    bellyGlowStrong = false;
    hudGlowUntil = 0;
    celebrationUntil = 0;
    shakeUntil = 0;
    pendingGameOverAt = 0;
    keyboardArmsFlashUntil = 0;
    particles = [];
    shockwaves = [];
    smoothBody = null;
    ui.bellyFill?.classList.remove('warning', 'glowing');
    ui.gameOverContainer.hidden = true;
    ui.trainerText.textContent = '';
}

function restartGame() {
    stopBgMusic();
    sounds.music?.stop();
    game.reset();
    resetVisualState();
    ui.pauseButton.textContent = 'Pausa';
    ui.cameraStatus.textContent = keyboardMode
        ? 'Setas/WASD para mover · Espaço/E ativa o poder quando cheio.'
        : 'Fica de pé na zona iluminada durante três segundos.';
    syncHud();
}

function goHome() {
    if (!inGame) return;
    stopBgMusic();
    stopCamera();
    keyboardMode = false;
    heldKeys.clear();
    cameraState = 'idle';
    sounds.music?.stop();
    game.reset();
    resetVisualState();
    ui.gameView.hidden = true;
    ui.homeView.hidden = false;
    ui.pauseButton.disabled = true;
    ui.pauseButton.textContent = 'Pausa';
    inGame = false;
    noLoop();
    syncHud();
    ui.playButton.focus();
}
