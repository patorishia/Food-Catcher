'use strict';

const WIDTH = 640;
const HEIGHT = 480;
const START_ZONE = { x: 220, y: 200, w: 200, h: 280 };
const messages = [
    'Welcome to the game!',
    'Move to catch healthy food!',
    'Avoid fast food!',
    'Raise both elbows to activate special mode!'
];

let game;
let camera;
let detector;
let detectionTimer = null;
let detectionGeneration = 0;
let pose = null;
let lastPoseAt = 0;
let cameraState = 'idle';
let countdownStart = null;
let startFlashUntil = 0;
let warningUntil = 0;
let lastMessageIndex = -1;
let highScore = 0;
let healthyImages = [];
let fastFoodImages = [];
let goldenApple;
let sounds = {};
let ui;

function preload() {
    healthyImages = ['apple', 'avocado', 'broccoli'].map(name => loadImage('images/' + name + '.png'));
    fastFoodImages = ['french-fries', 'pizza', 'donut'].map(name => loadImage('images/' + name + '.png'));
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
    createCanvas(WIDTH, HEIGHT).parent('gameCanvas');
    ui = Object.fromEntries([
        'lives', 'score', 'trainerText', 'gameOverContainer', 'finalScore',
        'highScore', 'restartButton', 'cameraButton', 'cameraStatus'
    ].map(id => [id, document.getElementById(id)]));
    try {
        const saved = Number(localStorage.getItem('highScore'));
        if (Number.isFinite(saved) && saved > 0) highScore = Math.floor(saved);
    } catch (_) { /* Storage may be unavailable. */ }
    game = new FoodGame(Math.random, handleGameEvent);
    ui.cameraButton.addEventListener('click', startCamera);
    ui.restartButton.addEventListener('click', restartGame);
    window.addEventListener('pagehide', stopCamera);
    syncHud();
}

async function startCamera() {
    if (cameraState === 'loading' || cameraState === 'ready') return;
    cameraState = 'loading';
    ui.cameraButton.disabled = true;
    ui.cameraStatus.textContent = 'Starting camera and pose model…';
    try {
        // Audio browsers require a user gesture before playback.
        if (typeof userStartAudio === 'function') Promise.resolve(userStartAudio()).catch(() => {});
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera requires localhost or HTTPS.');
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: WIDTH, height: HEIGHT }, audio: false });
        camera = document.createElement('video');
        camera.width = WIDTH;
        camera.height = HEIGHT;
        camera.muted = true;
        camera.playsInline = true;
        camera.srcObject = stream;
        await camera.play();
        detector = ml5.bodyPose('MoveNet');
        await detector.ready;
        cameraState = 'ready';
        detectNext(++detectionGeneration);
        ui.cameraButton.hidden = true;
        ui.cameraStatus.textContent = 'Move your nose into the green zone to start.';
    } catch (error) {
        stopCamera();
        cameraState = 'error';
        ui.cameraButton.disabled = false;
        ui.cameraStatus.textContent = 'Could not start camera or model. Check camera permission and the internet connection, then retry.';
        console.error('Camera or model failed:', error);
    }
}

function stopCamera() {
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
        // Keep inference sequential and limit its frequency on fast devices.
        detectionTimer = setTimeout(() => detectNext(generation), 66);
    } catch (error) {
        if (generation !== detectionGeneration) return;
        stopCamera();
        cameraState = 'error';
        ui.cameraButton.hidden = false;
        ui.cameraButton.disabled = false;
        ui.cameraStatus.textContent = 'Pose tracking stopped. Please retry the camera.';
        console.error('Pose detection failed:', error);
    }
}

function receivePoses(results) {
    const points = results?.[0]?.keypoints;
    if (!points) {
        pose = null;
        return;
    }
    const findPoint = name => points.find(p => p.name?.replace(/_/g, '').toLowerCase() === name);
    const reliable = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.confidence ?? 0) >= 0.3;
    const nose = findPoint('nose');
    if (!reliable(nose)) {
        pose = null;
        return;
    }
    const ls = findPoint('leftshoulder');
    const rs = findPoint('rightshoulder');
    const le = findPoint('leftelbow');
    const re = findPoint('rightelbow');
    pose = {
        x: WIDTH - nose.x,
        y: nose.y,
        armsRaised: Boolean(reliable(ls) && reliable(rs) && reliable(le) && reliable(re)
            && le.y < ls.y - 15 && re.y < rs.y - 15)
    };
    lastPoseAt = performance.now();
}

function draw() {
    background(25);
    if (camera && camera.readyState >= 2) {
        push();
        translate(WIDTH, 0);
        scale(-1, 1);
        drawingContext.drawImage(camera, 0, 0, WIDTH, HEIGHT);
        pop();
    }
    if (!game) return;
    const now = performance.now();
    const activePose = pose && now - lastPoseAt < 500 ? pose : null;
    if (game.state === 'ready') {
        const inside = activePose && activePose.x > START_ZONE.x && activePose.x < START_ZONE.x + START_ZONE.w
            && activePose.y > START_ZONE.y && activePose.y < START_ZONE.y + START_ZONE.h;
        if (inside) {
            if (countdownStart === null) countdownStart = now;
            const remaining = Math.ceil((3000 - (now - countdownStart)) / 1000);
            if (remaining <= 0) {
                game.start();
                countdownStart = null;
                startFlashUntil = now + 800;
            }
        } else {
            countdownStart = null;
        }
        if (game.state === 'ready') {
            drawStartZone();
            if (countdownStart !== null) {
                drawCentered(String(Math.max(1, Math.ceil((3000 - (now - countdownStart)) / 1000))), HEIGHT / 2);
            }
        }
    }
    if (game.state === 'playing') {
        if (activePose) {
            // Limit simulation jumps after tab switches or slow inference.
            game.tick(Math.min(deltaTime / 1000, 0.05), activePose, WIDTH, HEIGHT);
        } else {
            game.armsWereRaised = false;
        }
        for (const food of game.foods) {
            const img = food.type === 'special' ? goldenApple
                : (food.type === 'healthy' ? healthyImages : fastFoodImages)[food.variant];
            image(img, food.x, food.y, food.size, food.size);
        }
        if (activePose) {
            push();
            noStroke();
            fill(255, 255, 255, 180);
            circle(activePose.x, activePose.y, 10);
            pop();
        }
        if (game.specialLeft > 0) {
            drawCentered('Golden Apple Mode · ' + Math.ceil(game.specialLeft) + 's', 40, '#ffd700');
        } else if (startFlashUntil > now) {
            drawCentered('START!', HEIGHT / 2);
        }
        if (!activePose) drawCentered('Move back into view to continue', HEIGHT / 2);
    }
    if (game.state === 'ready') {
        const index = Math.floor(now / 4000) % messages.length;
        if (index !== lastMessageIndex) {
            ui.trainerText.textContent = messages[index];
            lastMessageIndex = index;
        }
    } else if (warningUntil && now >= warningUntil) {
        ui.trainerText.textContent = '';
        warningUntil = 0;
    }
}

function drawStartZone() {
    push();
    fill(0, 255, 0, 75);
    stroke(0, 255, 0);
    rect(START_ZONE.x, START_ZONE.y, START_ZONE.w, START_ZONE.h);
    noStroke();
    fill(255);
    textAlign(CENTER, CENTER);
    textSize(18);
    text('Stay here to start', WIDTH / 2, START_ZONE.y + START_ZONE.h / 2);
    pop();
}

function drawCentered(label, y, color = '#ffffff') {
    push();
    noStroke();
    fill(color);
    textAlign(CENTER, CENTER);
    textSize(28);
    text(label, WIDTH / 2, y);
    pop();
}

function playSound(name) {
    const sound = sounds[name];
    if (sound && typeof getAudioContext === 'function' && getAudioContext().state === 'running') sound.play();
}

function syncHud() {
    ui.score.textContent = 'SCORE: ' + game.score + ' XP';
    ui.lives.textContent = 'LIVES: ' + '❤️'.repeat(game.lives) + '🤍'.repeat(3 - game.lives);
}

function handleGameEvent(event) {
    if (event === 'start') {
        ui.trainerText.textContent = '';
        ui.cameraStatus.textContent = 'Game in progress.';
    } else if (event === 'healthy' || event === 'hurt') {
        playSound(event);
        syncHud();
        if (event === 'hurt') {
            ui.trainerText.textContent = 'Avoid fast food!';
            warningUntil = performance.now() + 2000;
        }
    } else if (event === 'special') {
        playSound('special');
        if (sounds.music && !sounds.music.isPlaying() && getAudioContext().state === 'running') sounds.music.loop();
    } else if (event === 'specialEnd') {
        sounds.music?.stop();
    } else if (event === 'over') {
        sounds.music?.stop();
        playSound('over');
        highScore = Math.max(highScore, game.score);
        try { localStorage.setItem('highScore', String(highScore)); } catch (_) { /* Storage may be unavailable. */ }
        ui.finalScore.textContent = 'YOUR SCORE: ' + game.score + ' XP';
        ui.highScore.textContent = 'HIGHEST SCORE: ' + highScore + ' XP';
        ui.gameOverContainer.classList.add('visible');
        ui.restartButton.focus();
        ui.cameraStatus.textContent = 'Game over.';
    }
}

function restartGame() {
    sounds.music?.stop();
    game.reset();
    countdownStart = null;
    startFlashUntil = 0;
    warningUntil = 0;
    lastMessageIndex = -1;
    ui.gameOverContainer.classList.remove('visible');
    ui.cameraStatus.textContent = 'Move your nose into the green zone to start.';
    syncHud();
}
