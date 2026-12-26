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

test('four different groups complete a plate and award a bonus', () => {
    const { game, events } = makeGame();
    for (const variant of [0, 0, 1, 2, 3]) {
        game.foods.push(item('healthy', variant));
        game.tick(0.01, pose, 640, 480);
    }
    assert.equal(game.score, 9);
    assert.equal(game.platesCompleted, 1);
    assert.equal(game.plate.size, 0);
    assert.equal(events.filter(e => e === 'plate').length, 1);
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

test('last hit ends the game without negative lives', () => {
    const { game, events } = makeGame();
    game.lives = 1;
    game.foods.push(item('fastfood'), item('fastfood'));
    game.tick(0.01, pose, 640, 480);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.state, 'over');
    assert.equal(game.lives, 0);
    assert.deepEqual(events, ['start', 'hurt', 'over']);
});

test('golden apple starts and ends the special mode', () => {
    const { game, events } = makeGame();
    game.foods.push(item('fastfood', 0, 300, 0), item('special'));
    game.tick(0.01, pose, 640, 480);
    assert.ok(game.specialLeft > 0);
    assert.equal(game.foods.some(f => f.type === 'fastfood'), false);
    game.tick(10, pose, 640, 480);
    assert.equal(game.specialLeft, 0);
    assert.ok(events.includes('specialEnd'));
});

test('missing pose pauses simulation and offscreen food is removed', () => {
    const { game } = makeGame();
    game.foods.push(item('healthy', 0, 0, 481));
    game.tick(1, null, 640, 480);
    assert.equal(game.foods[0].y, 481);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.foods.length, 0);
    game.reset();
    assert.equal(game.state, 'ready');
    assert.equal(game.lives, 3);
    assert.equal(game.score, 0);
    assert.equal(game.plate.size, 0);
});
