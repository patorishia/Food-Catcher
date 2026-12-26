const test = require('node:test');
const assert = require('node:assert/strict');
const FoodGame = require('./game-core.js');

const pose = { x: 100, y: 100 };
function makeGame() {
    const events = [];
    const game = new FoodGame(() => 0.9, event => events.push(event));
    game.start();
    game.spawnIn = 100;
    return { game, events };
}
function item(type, variant = 0, x = 72, y = 72) {
    return { type, variant, x, y, size: 56 };
}

test('food scores once and is removed', () => {
    const { game, events } = makeGame();
    game.foods.push(item('healthy'));
    game.tick(0.01, pose, 640, 480);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.score, 1);
    assert.equal(game.foods.length, 0);
    assert.deepEqual(events, ['start', 'healthy']);
});

test('fast food inflates the balloon belly and varied healthy food shrinks it faster', () => {
    const { game } = makeGame();
    game.foods.push(item('fastfood'), item('fastfood'));
    game.tick(0.01, pose, 640, 480);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.belly, 50);
    assert.equal(game.bellyRatio, 0.5);
    assert.equal(game.lives, 2);

    game.foods.push(item('healthy', 0));
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.belly, 50 - FoodGame.BELLY_SHRINK_VARIED);

    game.foods.push(item('healthy', 0));
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.belly, 50 - FoodGame.BELLY_SHRINK_VARIED - FoodGame.BELLY_SHRINK_HEALTHY);
});

test('four different groups complete a plate, award a bonus, and deflate the belly', () => {
    const { game, events } = makeGame();
    game.belly = 80;
    for (const variant of [0, 0, 1, 2, 3]) {
        game.foods.push(item('healthy', variant));
        game.tick(0.01, pose, 640, 480);
    }
    assert.equal(game.score, 9);
    assert.equal(game.platesCompleted, 1);
    assert.equal(game.plate.size, 0);
    assert.equal(events.filter(e => e === 'plate').length, 1);
    assert.equal(game.belly, 0);
});

test('level changes at score thresholds', () => {
    const { game, events } = makeGame();
    game.score = 9;
    game.foods.push(item('healthy'));
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.level, 1);
    assert.ok(events.includes('levelUp'));
    game.score = 24;
    assert.equal(game.level, 2);
    game.score = 42;
    assert.equal(game.level, 3);
});

test('max belly meter bursts and ends the game without overflowing', () => {
    const { game, events } = makeGame();
    game.belly = 75;
    game.foods.push(item('fastfood'), item('fastfood'));
    game.tick(0.01, pose, 640, 480);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.state, 'over');
    assert.equal(game.burst, true);
    assert.equal(game.belly, FoodGame.BELLY_MAX);
    assert.equal(game.lives, 0);
    assert.deepEqual(events, ['start', 'hurt', 'burst', 'over']);
});

test('golden apple starts and ends special mode without draining arm power', () => {
    const { game, events } = makeGame();
    game.belly = 50;
    game.foods.push(item('fastfood', 0, 300, 0), item('special'));
    game.tick(0.01, pose, 640, 480);
    assert.ok(game.specialLeft > 0);
    assert.equal(game.powerCharge, FoodGame.POWER_MAX);
    assert.equal(game.belly, 50 - FoodGame.BELLY_SHRINK_SPECIAL);
    assert.equal(game.foods.some(f => f.type === 'fastfood'), false);
    game.tick(10, pose, 640, 480);
    assert.equal(game.specialLeft, 0);
    assert.ok(events.includes('specialEnd'));
});

test('raised arms power consumes charge, clears extras, and recharges with balanced plates', () => {
    const { game, events } = makeGame();
    game.belly = 50;
    game.foods.push(item('fastfood', 0, 300, 0));
    assert.equal(game.powerReady, true);
    assert.equal(game.activateSpecial('arms'), true);
    assert.equal(game.powerCharge, 0);
    assert.equal(game.powerReady, false);
    assert.equal(game.belly, 30);
    assert.equal(game.foods.length, 0);
    assert.equal(game.activateSpecial('arms'), false);

    game.tick(10, pose, 640, 480);
    assert.ok(events.includes('specialEnd'));

    for (const variant of [0, 1, 2, 3]) {
        game.foods.push(item('healthy', variant));
        game.tick(0.01, pose, 640, 480);
    }
    assert.equal(game.powerCharge, FoodGame.POWER_MAX);
    assert.equal(game.powerReady, true);
});

test('missing pose pauses simulation and offscreen food is removed', () => {
    const { game } = makeGame();
    game.foods.push(item('healthy', 0, 0, 481));
    game.tick(1, null, 640, 480);
    assert.equal(game.foods[0].y, 481);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.foods.length, 0);
    game.belly = 50;
    game.powerCharge = 20;
    game.burst = true;
    game.reset();
    assert.equal(game.state, 'ready');
    assert.equal(game.belly, 0);
    assert.equal(game.powerCharge, FoodGame.POWER_MAX);
    assert.equal(game.burst, false);
    assert.equal(game.lives, 4);
    assert.equal(game.score, 0);
    assert.equal(game.plate.size, 0);
});
