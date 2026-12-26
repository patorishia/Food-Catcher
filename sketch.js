'use strict';

const WIDTH = 640;
const HEIGHT = 480;
const START_ZONE = { x: 180, y: 120, w: 280, h: 270 };
let game, camera, detector, ui;
let pose = null;
let lastPoseAt = 0;
let cameraState = 'idle';
let cameraRequest = 0;
let detectionGeneration = 0;
let detectionTimer = null;
let inGame = false;
let keyboardMode = false;
let keyboardPose = { x: WIDTH / 2, y: HEIGHT / 2 + 20 };
const heldKeys = new Set();
let paused = false;
let countdownStart = null;
let flashUntil = 0;
let flashText = '';
let highScore = 0;
let healthyImages = [], extraImages = [], goldenApple;
let sounds = {};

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
    ui = Object.fromEntries([
        'homeView', 'gameView', 'brandLink', 'playButton', 'keyboardButton', 'howButton', 'howDialog', 'closeHow',
        'pauseButton', 'homeButton', 'overHomeButton', 'cameraButton', 'cameraStatus',
        'lives', 'score', 'plateCount', 'plateProgress', 'levelTitle', 'trainerText',
        'gameOverContainer', 'finalScore', 'highScore', 'restartButton'
    ].map(id => [id, document.getElementById(id)]));
    try {
        const saved = Number(localStorage.getItem('highScore'));
        if (Number.isFinite(saved) && saved > 0) highScore = Math.floor(saved);
    } catch (_) { /* O armazenamento pode estar indisponível. */ }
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
    window.addEventListener('pagehide', stopCamera);
    window.addEventListener('keydown', event => {
        const key = event.key.toLowerCase();
        if (inGame && keyboardMode && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(key)) {
            event.preventDefault();
            heldKeys.add(key);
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
    if (typeof userStartAudio === 'function') Promise.resolve(userStartAudio()).catch(() => {});
    keyboardPose = { x: WIDTH / 2, y: HEIGHT / 2 + 20 };
    ui.homeView.hidden = true;
    ui.gameView.hidden = false;
    loop();
    if (useKeyboard) {
        ui.pauseButton.disabled = false;
        ui.cameraStatus.textContent = 'Usa as setas ou WASD para mover o marcador.';
    } else startCamera();
}

async function startCamera() {
    if (cameraState === 'loading' || cameraState === 'ready') return;
    const request = ++cameraRequest;
    cameraState = 'loading';
    ui.cameraButton.hidden = true;
    ui.cameraStatus.textContent = 'A iniciar a câmara e o modelo…';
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
        ui.cameraStatus.textContent = 'Coloca o nariz na zona iluminada durante três segundos.';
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

function receivePoses(results) {
    const points = results?.[0]?.keypoints;
    const nose = points?.find(point => point.name === 'nose');
    if (!nose || !Number.isFinite(nose.x) || !Number.isFinite(nose.y) || (nose.confidence ?? 0) < 0.3) {
        pose = null;
        return;
    }
    pose = { x: WIDTH - nose.x, y: nose.y };
    lastPoseAt = performance.now();
}

function draw() {
    if (!inGame) return;
    background(77, 29, 65);
    if (keyboardMode) {
        push();
        stroke(255, 157, 205, 35);
        strokeWeight(1);
        for (let x = 0; x < WIDTH; x += 32) line(x, 0, x, HEIGHT);
        for (let y = 0; y < HEIGHT; y += 32) line(0, y, WIDTH, y);
        pop();
        if (!paused) {
            const step = Math.min(deltaTime / 1000, 0.05) * 250;
            const horizontal = Number(heldKeys.has('arrowright') || heldKeys.has('d')) - Number(heldKeys.has('arrowleft') || heldKeys.has('a'));
            const vertical = Number(heldKeys.has('arrowdown') || heldKeys.has('s')) - Number(heldKeys.has('arrowup') || heldKeys.has('w'));
            keyboardPose.x = Math.max(0, Math.min(WIDTH, keyboardPose.x + step * horizontal));
            keyboardPose.y = Math.max(0, Math.min(HEIGHT, keyboardPose.y + step * vertical));
        }
    } else if (camera && camera.readyState >= 2) {
        push();
        translate(WIDTH, 0);
        scale(-1, 1);
        drawingContext.drawImage(camera, 0, 0, WIDTH, HEIGHT);
        pop();
    } else {
        drawCentered('Food Catcher', HEIGHT / 2 - 18, '#ffd4e9');
        drawCentered('A aguardar a câmara…', HEIGHT / 2 + 22, '#fff1c8', 17);
    }
    const now = performance.now();
    const activePose = keyboardMode ? keyboardPose : pose && now - lastPoseAt < 700 ? pose : null;
    if (paused) {
        drawCentered('Em pausa', HEIGHT / 2);
        return;
    }
    if (game.state === 'ready' && (keyboardMode || cameraState === 'ready')) {
        const inside = activePose && activePose.x > START_ZONE.x && activePose.x < START_ZONE.x + START_ZONE.w
            && activePose.y > START_ZONE.y && activePose.y < START_ZONE.y + START_ZONE.h;
        if (inside) {
            if (countdownStart === null) countdownStart = now;
            if (now - countdownStart >= 3000) {
                game.start();
                countdownStart = null;
                flash('Começa!', 800);
            }
        } else countdownStart = null;
        if (game.state === 'ready') {
            drawStartZone();
            if (countdownStart !== null) {
                drawCentered(String(Math.max(1, Math.ceil((3000 - (now - countdownStart)) / 1000))), HEIGHT / 2);
            }
        }
    }
    if (game.state === 'playing') {
        if (activePose) game.tick(Math.min(deltaTime / 1000, 0.05), activePose, WIDTH, HEIGHT);
        for (const food of game.foods) {
            const img = food.type === 'special' ? goldenApple
                : (food.type === 'healthy' ? healthyImages : extraImages)[food.variant];
            image(img, food.x, food.y, food.size, food.size);
        }
        if (activePose) {
            push();
            stroke(72, 22, 61);
            strokeWeight(2);
            fill(255, 215, 235);
            circle(activePose.x, activePose.y, 13);
            pop();
        } else if (game.state === 'playing') {
            drawCentered('Volta à vista da câmara', HEIGHT / 2, '#fff1c8');
        }
        if (game.specialLeft > 0) {
            drawCentered('Chuva dourada · ' + Math.ceil(game.specialLeft) + 's', 30, '#ffe070', 20);
        }
    }
    if (flashUntil > now) drawCentered(flashText, 62, '#fff1c8', 23);
    else if (ui.trainerText.textContent) ui.trainerText.textContent = '';
}

function drawStartZone() {
    push();
    fill(255, 143, 199, 85);
    stroke(255, 224, 242);
    strokeWeight(3);
    rect(START_ZONE.x, START_ZONE.y, START_ZONE.w, START_ZONE.h, 18);
    noStroke();
    fill(255);
    textAlign(CENTER, CENTER);
    textSize(18);
    text(keyboardMode ? 'Fica nesta zona' : 'Coloca aqui o nariz', WIDTH / 2, START_ZONE.y + 26);
    pop();
}

function drawCentered(label, y, color = '#ffffff', size = 28) {
    push();
    stroke(72, 22, 61);
    strokeWeight(5);
    fill(color);
    textAlign(CENTER, CENTER);
    textSize(size);
    text(label, WIDTH / 2, y);
    pop();
}

function flash(message, duration = 1800) {
    flashText = message;
    flashUntil = performance.now() + duration;
    ui.trainerText.textContent = message;
}

function playSound(name) {
    if (sounds[name] && typeof getAudioContext === 'function' && getAudioContext().state === 'running') {
        sounds[name].play();
    }
}

function syncHud() {
    ui.score.textContent = 'Pontos: ' + game.score;
    ui.lives.textContent = 'Vidas: ' + '♥'.repeat(game.lives) + '♡'.repeat(3 - game.lives);
    ui.plateCount.textContent = 'Pratos: ' + game.platesCompleted;
    const level = FoodGame.LEVELS[game.level];
    ui.levelTitle.textContent = 'Nível ' + (game.level + 1) + ' · ' + level.name;
    ui.plateProgress.querySelectorAll('[data-group]').forEach(element => {
        element.classList.toggle('collected', game.plate.has(Number(element.dataset.group)));
    });
}

function handleGameEvent(event) {
    if (event === 'start') {
        ui.cameraStatus.textContent = keyboardMode ? 'Usa as setas ou WASD para mover o marcador.'
            : 'Move o nariz para apanhar os alimentos.';
    } else if (event === 'healthy' || event === 'hurt') {
        playSound(event);
        syncHud();
        if (event === 'hurt') flash('Cuidado com os extras!');
    } else if (event === 'plate') {
        syncHud();
        flash('Prato equilibrado! +4');
    } else if (event === 'levelUp') {
        syncHud();
        flash('Nível ' + (game.level + 1) + '!', 2200);
    } else if (event === 'special') {
        playSound('special');
        if (sounds.music && !sounds.music.isPlaying() && getAudioContext().state === 'running') sounds.music.loop();
    } else if (event === 'specialEnd') {
        sounds.music?.stop();
    } else if (event === 'over') {
        sounds.music?.stop();
        playSound('over');
        highScore = Math.max(highScore, game.score);
        try { localStorage.setItem('highScore', String(highScore)); } catch (_) { /* Sem armazenamento. */ }
        ui.finalScore.textContent = 'Pontos: ' + game.score + ' · Pratos: ' + game.platesCompleted;
        ui.highScore.textContent = 'Recorde: ' + highScore;
        ui.gameOverContainer.hidden = false;
        ui.restartButton.focus();
        ui.cameraStatus.textContent = 'Fim do jogo.';
    }
}

function togglePause() {
    paused = !paused;
    countdownStart = null;
    ui.pauseButton.textContent = paused ? 'Retomar' : 'Pausa';
    ui.cameraStatus.textContent = paused ? 'Jogo em pausa.' : keyboardMode
        ? 'Usa as setas ou WASD para mover o marcador.'
        : game.state === 'ready' ? 'Coloca o nariz na zona iluminada durante três segundos.'
        : 'Move o nariz para apanhar os alimentos.';
    if (paused) sounds.music?.stop();
    else if (game.specialLeft > 0 && getAudioContext().state === 'running') sounds.music?.loop();
}

function restartGame() {
    sounds.music?.stop();
    game.reset();
    paused = false;
    countdownStart = null;
    flashUntil = 0;
    ui.pauseButton.textContent = 'Pausa';
    ui.gameOverContainer.hidden = true;
    ui.trainerText.textContent = '';
    ui.cameraStatus.textContent = keyboardMode ? 'Usa as setas ou WASD para mover o marcador.'
        : 'Coloca o nariz na zona iluminada durante três segundos.';
    syncHud();
}

function goHome() {
    if (!inGame) return;
    stopCamera();
    keyboardMode = false;
    heldKeys.clear();
    cameraState = 'idle';
    sounds.music?.stop();
    game.reset();
    paused = false;
    countdownStart = null;
    flashUntil = 0;
    ui.gameOverContainer.hidden = true;
    ui.gameView.hidden = true;
    ui.homeView.hidden = false;
    ui.pauseButton.disabled = true;
    ui.pauseButton.textContent = 'Pausa';
    inGame = false;
    noLoop();
    syncHud();
    ui.playButton.focus();
}
