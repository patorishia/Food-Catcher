const test = require('node:test');
const assert = require('node:assert/strict');
const FoodGame = require('./game-core.js');

const pose = { x: 100, y: 100, armsRaised: false };

function makeGame() {
    const events = [];
    const game = new FoodGame(() => 0.9, event => events.push(event));
    game.start();
    game.spawnIn = 100;
    return { game, events };
}

function item(type, x = 75, y = 75) {
    return { type, x, y, size: 50, variant: 0 };
}

test('healthy food scores once and is removed', () => {
    const { game, events } = makeGame();
    game.foods.push(item('healthy'));
    game.tick(0.01, pose, 640, 480);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.score, 1);
    assert.equal(game.foods.length, 0);
    assert.deepEqual(events, ['start', 'healthy']);
});

test('last hit ends the game and subsequent ticks cannot reduce lives', () => {
    const { game, events } = makeGame();
    game.lives = 1;
    game.foods.push(item('fastfood'), item('fastfood'));
    game.tick(0.01, pose, 640, 480);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.state, 'over');
    assert.equal(game.lives, 0);
    assert.deepEqual(events, ['start', 'hurt', 'over']);
});

test('special mode expires and holding the gesture does not retrigger it', () => {
    const { game, events } = makeGame();
    const raised = { ...pose, armsRaised: true };
    game.tick(0.01, raised, 640, 480);
    assert.ok(game.specialLeft > 0);
    game.tick(10, raised, 640, 480);
    game.tick(0.01, raised, 640, 480);
    assert.equal(game.specialLeft, 0);
    assert.equal(events.filter(e => e === 'special').length, 1);
    game.tick(0.01, pose, 640, 480);
    game.tick(0.01, raised, 640, 480);
    assert.equal(events.filter(e => e === 'special').length, 2);
});

test('golden apple removes fast food safely during collision processing', () => {
    const { game, events } = makeGame();
    game.foods.push(item('fastfood', 0, 0), item('special'), item('fastfood', 300, 0));
    game.tick(0.01, pose, 640, 480);
    assert.ok(game.specialLeft > 0);
    assert.equal(game.foods.some(f => f.type === 'fastfood'), false);
    assert.ok(events.includes('special'));
});

test('missing pose pauses simulation and offscreen food is removed', () => {
    const { game } = makeGame();
    game.foods.push(item('healthy', 0, 481));
    game.tick(1, null, 640, 480);
    assert.equal(game.foods[0].y, 481);
    game.tick(0.01, pose, 640, 480);
    assert.equal(game.foods.length, 0);
    game.reset();
    assert.equal(game.state, 'ready');
    assert.equal(game.lives, 3);
    assert.equal(game.score, 0);
});
