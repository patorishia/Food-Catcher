let video;
let bodyPose;
let poses = [];
let foods = [];
let badFoods = [];
let score = 0;
let highScore = localStorage.getItem("highScore") || 0;
let lives = 3;
let gameOver = false;
let modelReadyFlag = false;
let minDistance = 80;

let goldenApple;  // Variable for the golden apple
let goldenAppleActivated = false;  // Flag to check if the golden apple was collected
let goldenAppleTime = 0; 
let showSpecialModeText = false; 

let specialModeTimer = 0;   // Special mode activation time
let specialModeDuration = 10000; // Duration of special mode in milliseconds

let gameStarted = false;

let startZone = {
    x: 320 - 100,
    y: 200,
    w: 200,
    h: 280
};

let countdown = 3;
let countdownStarted = false;
let countdownTimer = 0;
let startVisibleTime = 2000;  // Time that "START" remains visible
let startShownTime = 0;
let countdownVisible = true;

// Trainer's messages
let trainerMessages = [
    "Welcome to the game!",
    "Move to catch healthy food!",
    "Avoid fast food!",
    "Good luck! 🍀"
];
let currentMessage = "";
let messageIndex = 0;
let splitMessages = []; // To store parts of long messages
let splitIndex = 0; // Current message part index

let healthyImages = [];
let fastFoodImages = [];

let playerX, playerY;

let successSound, loseSound, gameOverSound;

function preload() {
    // Load images for healthy foods
    healthyImages.push(loadImage('images/apple.png'));
    healthyImages.push(loadImage('images/avocado.png'));
    healthyImages.push(loadImage('images/broccoli.png'));

    // Load images for fast foods
    fastFoodImages.push(loadImage('images/french-fries.png'));
    fastFoodImages.push(loadImage('images/pizza.png'));
    fastFoodImages.push(loadImage('images/donut.png'));
  
    // Special mode image
    goldenApple = loadImage('goldenApple.png');

    // Load sounds
    successSound = loadSound('images/pop.mp3');  // Sound played on success (when collecting healthy food)
    loseSound = loadSound('images/loose.mp3');   // Sound played when losing (hitting fast food)
    gameOverSound = loadSound('images/fail.mp3'); // Sound played when game over
    specialModeSound = loadSound('specialModeSound.mp3');  // Sound for activating special mode
    specialModeMusic = loadSound('specialModeMusic.mp3');  // Music for special mode
}

function setup() {
    createCanvas(640, 480);
    createGameBar();

    // Set up video capture
    video = createCapture(VIDEO);
    video.size(640, 480);
    video.hide();
    video.flipped = true;

    // Alternates trainer messages every 4 seconds
    setInterval(displayTrainerMessage, 4000);

    // Initialize BodyPose model
    bodyPose = ml5.bodyPose(video, modelLoaded);  // Pass the callback function

    // Initialize game bar
    updateScore();
    updateLives();
    displayTrainerMessage();
}

function modelLoaded() {
    console.log("BodyPose model loaded!");
    modelReadyFlag = true;  // Mark that the model has been loaded
    detectPoses();          // Start detecting poses once the model is ready
}

function createGameBar() {
    let livesElement = select("#lives");
    let scoreElement = select("#score");

    updateScore();
    updateLives();
}

function displayTrainerMessage() {
    let trainerTextElement = select("#trainerText");
    if (!trainerTextElement) return;

    // If the game has started, hide only the text, but not the image
    if (gameStarted) {
        trainerTextElement.html("").style("display", "none");
        return;
    }

    // Display the current trainer message
    trainerTextElement.html(trainerMessages[messageIndex]);
    messageIndex = (messageIndex + 1) % trainerMessages.length;
    trainerTextElement.style("display", "block");  // Ensure the message is displayed
}

function displayFastFoodMessage() {
    let trainerTextElement = select("#trainerText");
    if (!trainerTextElement) return;

    // Display warning message for fast food
    trainerTextElement.style("display", "block");
    trainerTextElement.html("Avoid fast food! ⚠️");

    // Hide the message after 2 seconds
    setTimeout(() => {
        if (gameStarted) {
            trainerTextElement.style("display", "none"); // Hide warning message after 2 seconds
        } else {
            displayTrainerMessage(); // Show normal message again
        }
    }, 2000);
}

function detectPoses() {
    if (modelReadyFlag && bodyPose) {
        bodyPose.detect(video, gotPoses); // Start detecting poses
    } else {
        console.log("BodyPose model is not ready yet."); // If the model is not ready yet
    }
}

function gotPoses(results) {
    if (results && results.length > 0) {
        poses = results;
        let keypoints = poses[0].keypoints;

        let nose = keypoints.find(k => k.name === 'nose');
        let leftShoulder = keypoints.find(k => k.name === 'leftShoulder');
        let rightShoulder = keypoints.find(k => k.name === 'rightShoulder');
        let leftElbow = keypoints.find(k => k.name === 'leftElbow');
        let rightElbow = keypoints.find(k => k.name === 'rightElbow');

        if (nose && nose.x !== undefined && nose.y !== undefined) {
            playerX = width - nose.x;  // Set player's X position based on nose's position
            playerY = nose.y;          // Set player's Y position based on nose's position
        }

        // Here you could check shoulder and elbow positions for triggering special mode
        checkArmsPosition(leftShoulder, rightShoulder, leftElbow, rightElbow);
    }
}
function draw() {
    image(video, 0, 0, width, height);

    drawStartZone();  // Draw the start zone where the player must be to start the game

    if (!gameStarted) {
        checkStartCondition();  // Check if the player is in the correct zone to start the game
    }

    if (gameStarted && !gameOver) {
        updateGame();  // Update game state when the game is active
        displayGame(); // Display the game elements
        updateScore(); // Update the score display
        updateLives(); // Update the lives display
        displaySpecialModeText();  // Display the special mode message if activated
        updateSpecialMode();  // Handle the special mode logic
    } else if (gameOver) {
        displayGameOver();  // Show the game over screen
    }

    // Continuously detect poses if the model is ready
    if (modelReadyFlag) {
        detectPoses();  // Detect the player's body poses
    }

    if (!gameStarted && countdownStarted) {
        displayCountdown();  // Display the countdown before the game starts
    }
}

function updateGame() {
    // Regular game updates
    if (frameCount % 60 === 0) {
        // Add healthy food normally, but only if not in special mode
        let foodPos = getValidPosition();
        if (!goldenAppleActivated && foodPos) {
            foods.push(new Food(foodPos.x, 0, 'healthy'));  // Add healthy food
        }

        // Add fast food normally, but only if not in special mode
        if (!goldenAppleActivated) {
            let badFoodPos = getValidPosition();
            if (badFoodPos) {
                foods.push(new Food(badFoodPos.x, 0, 'fastfood'));  // Add fast food
            }
        }

        // Add special food (golden apple) with a 5% chance
        if (random() < 0.05) {  // 5% chance to spawn the golden apple
            let specialFoodPos = getValidPosition();
            if (specialFoodPos) {
                foods.push(new Food(specialFoodPos.x, 0, 'special'));  // Add golden apple
            }
        }
    }

    foods.forEach(f => f.update());  // Update the position of all food items
    detectCollisions();  // Detect collisions in the game

    // If special mode is activated, create healthy food rain
    if (goldenAppleActivated) {
        createHealthyFoodRain();  // Generate healthy food rain in special mode
    }
}

function displayGame() {
    // Display all foods (healthy and fast food)
    foods.forEach(f => f.display());
    badFoods.forEach(f => f.display());
}

function updateScore() {
    // Update the score display in the game UI
    let scoreElement = select("#score");
    if (scoreElement) {
        scoreElement.html(`SCORE: ${score} XP`);
    }
}

function updateLives() {
    // Update the lives display in the game UI
    let livesElement = select("#lives");
    if (livesElement) {
        // Show 3 hearts, filled or empty based on the player's lives
        let hearts = "❤️".repeat(lives) + "🤍".repeat(3 - lives); // Always show 3 hearts
        livesElement.html(`LIVES: ${hearts}`);
    }
}

function drawStartZone() {
    // Draw the start zone on the screen if the game hasn't started and the countdown isn't running
    if (!gameStarted && !countdownStarted) {
        fill(0, 255, 0, 100);  // Set a semi-transparent green color for the start zone
        stroke(0, 255, 0);  // Set the stroke color to green
        rect(startZone.x, startZone.y, startZone.w, startZone.h);  // Draw the start zone rectangle

        fill(255);  // Set the text color to white
        textSize(18);  // Set the text size
        text("Stay here to start", startZone.x + 20, startZone.y + startZone.h / 2);  // Display the start message
    }
}
function checkStartCondition() {
    if (poses.length > 0) {
        let keypoints = poses[0].keypoints;
        let nose = keypoints.find(k => k.name === 'nose');

        if (nose && nose.x !== undefined && nose.y !== undefined) {
            let playerX = width - nose.x;
            let playerY = nose.y;

            // Check if the player is inside the start zone
            if (
                playerX > startZone.x &&
                playerX < startZone.x + startZone.w &&
                playerY > startZone.y &&
                playerY < startZone.y + startZone.h
            ) {
                if (!countdownStarted) {
                    countdownStarted = true;
                    console.log("Countdown started!");
                    countdownTimer = millis();  // Start countdown timer
                }
            }
        }
    }
}

class Food {
    constructor(x, y, type) {
        this.x = x;
        this.y = y;
        this.type = type;  // 'healthy', 'fastfood', or 'special' (golden apple)
        
        // Randomly choose an image based on food type
        if (this.type === 'healthy') {
            this.img = healthyImages[floor(random(healthyImages.length))];
            this.size = 50;
        } else if (this.type === 'fastfood') {
            this.img = fastFoodImages[floor(random(fastFoodImages.length))];
            this.size = 50;
        } else if (this.type === 'special') {
            this.img = goldenApple;  // Golden apple image for special food
            this.size = 80;  // Bigger size for the golden apple
        }
    }

    update() {
        this.y += 3;  // Move the food down
    }

    display() {
        image(this.img, this.x, this.y, this.size, this.size);  // Display the food
    }

    checkCollision(playerX, playerY) {
        return dist(playerX, playerY, this.x, this.y) < this.size / 2;  // Check for collision with player
    }
}

function getValidPosition() {
    let maxAttempts = 10;
    let attempt = 0;

    while (attempt < maxAttempts) {
        let x = random(50, width - 50);
        let y = 0;

        let isValid = true;

        // Check if food overlaps with other food items
        for (let f of [...foods, ...badFoods]) {
            if (dist(x, y, f.x, f.y) < minDistance) {
                isValid = false;
                break;
            }
        }

        if (isValid) {
            return { x, y, isHealthy: random() < 0.5 };  // 50% chance of being healthy food
        }

        attempt++;
    }
    return null;
}

function detectCollisions() {
    if (poses.length > 0) {
        let keypoints = poses[0].keypoints;
        if (!keypoints) return;

        let nose = keypoints.find(k => k.name === 'nose');
        if (!nose || nose.x == null || nose.y == null) return;

        let playerX = width - nose.x;
        let playerY = nose.y;

        // Check for collisions with healthy food
        for (let i = foods.length - 1; i >= 0; i--) {
            let f = foods[i];
            if (f.checkCollision(playerX, playerY)) {
                if (f.type === 'healthy') {
                    successSound.play();
                    score += 1;
                } else if (f.type === 'fastfood') {
                    loseSound.play();
                    lives -= 1;
                    if (lives <= 0) {
                        gameOver = true;
                        gameOverSound.play();
                    }
                } else if (f.type === 'special') {
                    goldenAppleActivated = true;
                    goldenAppleTime = millis();  // Set time when golden apple is activated
                    specialModeSound.play();     // Play special mode sound
                    showSpecialModeText = true;  // Show special mode text
                }
                // Remove the food item after collision
                foods.splice(i, 1);
            }
        }
    }
}

function displayCountdown() {
    let elapsedTime = millis() - countdownTimer;

    if (elapsedTime < 3000) {
        countdown = 3 - floor(elapsedTime / 1000);
    } else {
        countdown = 0;
        if (startShownTime === 0) {
            startShownTime = millis(); // Set the time when "START" appeared
        }
    }

    fill(255, 0, 0);
    textSize(50);
    textAlign(CENTER, CENTER);

    if (countdown > 0) {
        text(countdown, width / 2, height / 2);
    } else {
        text("START!", width / 2, height / 2);

        // Keep "START" visible for a few more seconds before the game begins
        if (millis() - startShownTime > 2000) {
            gameStarted = true;
            countdownStarted = false;
        }
    }
}

function displayGameOver() {
    let gameOverContainer = select("#gameOverContainer");
    gameOverContainer.addClass('visible'); 
    
    select("#finalScore").html("YOUR SCORE: " + score + " XP");
    select("#highScore").html("HIGHEST SCORE: " + highScore + " XP");

    if (score > highScore) {
        highScore = score;
        localStorage.setItem("highScore", highScore);  // Save new high score
    }
}

function hideGameOver() {
    let gameOverContainer = select("#gameOverContainer");
    gameOverContainer.removeClass('visible'); 
}

function restartGame() {
    // Reset the game state
    location.reload();  // Reload the page to restart the game
}



function checkArmsPosition(leftShoulder, rightShoulder, leftElbow, rightElbow) {
    if (leftShoulder && rightShoulder && leftElbow && rightElbow) {
        console.log("Braços detectados!");  

        if (leftShoulder.y < leftElbow.y && rightShoulder.y < rightElbow.y) {
            
            if (!goldenAppleActivated) {
                goldenAppleActivated = true;
                specialModeTimer = millis(); 
                console.log("Modo especial ativado!");  
            }
        } else {
            
            if (goldenAppleActivated) {
                goldenAppleActivated = false;
                goldenAppleTime = 0; 
                specialModeMusic.stop(); 
                console.log("Modo especial desativado.");  
            }
        }
    } else {
        console.log("Braços NÃO detectados!");  
    }
}

function displaySpecialModeText() {
    if (showSpecialModeText) {
        fill(255, 215, 0);
        textSize(30);
        textAlign(CENTER, CENTER);
        text("Golden Apple Mode Active!", width / 2, height / 2 - 50);  // Display the special mode activation text
    }
}

function updateSpecialMode() {
    if (goldenAppleActivated && millis() - goldenAppleTime < specialModeDuration) {
        // Display the remaining time in special mode
        let timeLeft = specialModeDuration - (millis() - goldenAppleTime);
        displaySpecialModeTimer(timeLeft);  // Call function to show the timer on screen

        // Trigger the golden apple effect during the last seconds of activation
        if (millis() - goldenAppleTime >= specialModeDuration - 1000) {
            createHealthyFoodRain(); // Start the healthy food rain in the final seconds
        }

        showSpecialModeText = true;  // Display the special mode activation text
    } else {
        goldenAppleActivated = false;
        showSpecialModeText = false;
        specialModeMusic.stop();  // Stop the special mode music when the mode ends
    }

    // Play the special mode music if it is not playing
    if (goldenAppleActivated && !specialModeMusic.isPlaying()) {
        specialModeMusic.play();  // Start the special mode music
    }
}

function createHealthyFoodRain() {
    // Check if the special mode is activated
    if (goldenAppleActivated) {
        console.log("Special mode activated! Generating healthy food rain...");

        // Create multiple healthy food items (5 at a time)
        for (let i = 0; i < 5; i++) {
            let foodPos = getValidPosition();  // Generate a new valid position for each food item
            if (foodPos) {
                foods.push(new Food(foodPos.x, 0, 'healthy'));  // Add healthy food item to the game
            }
        }
    }
}

function displaySpecialModeTimer(timeLeft) {
    // Display the remaining time in special mode
    fill(255, 215, 0);
    textSize(30);
    textAlign(CENTER, CENTER);
    text("Time Left: " + Math.floor(timeLeft / 1000) + "s", width / 2, height / 2 + 50);  // Show the countdown timer
}
