(function (root) {
    'use strict';

    class FoodGame {
        constructor(random = Math.random, onEvent = () => {}) {
            this.random = random;
            this.onEvent = onEvent;
            this.reset();
        }

        reset() {
            this.foods = [];
            this.score = 0;
            this.lives = 3;
            this.state = 'ready';
            this.specialLeft = 0;
            this.spawnIn = 0;
            this.rainIn = 0;
            this.armsWereRaised = false;
        }

        start() {
            if (this.state !== 'ready') return;
            this.state = 'playing';
            this.onEvent('start');
        }

        spawn(type, width) {
            const size = type === 'special' ? 80 : 50;
            for (let attempt = 0; attempt < 10; attempt++) {
                const x = this.random() * Math.max(0, width - size);
                if (this.foods.some(f => Math.hypot(x + size / 2 - (f.x + f.size / 2), f.y + f.size / 2) < 80)) continue;
                this.foods.push({ x, y: -size, size, type, variant: Math.floor(this.random() * 3) });
                return true;
            }
            return false;
        }

        activateSpecial() {
            this.specialLeft = 10;
            this.foods = this.foods.filter(f => f.type !== 'fastfood');
            this.rainIn = 0;
            this.onEvent('special');
        }

        tick(dt, pose, width, height) {
            if (this.state !== 'playing' || !pose || dt <= 0) return;
            const raised = Boolean(pose.armsRaised);
            if (raised && !this.armsWereRaised && this.specialLeft <= 0) this.activateSpecial();
            this.armsWereRaised = raised;
            const wasSpecial = this.specialLeft > 0;
            this.specialLeft = Math.max(0, this.specialLeft - dt);
            if (wasSpecial && this.specialLeft === 0) this.onEvent('specialEnd');

            if (this.specialLeft > 0) {
                this.rainIn -= dt;
                if (this.rainIn <= 0) {
                    this.spawn('healthy', width);
                    this.rainIn = 0.25;
                }
            } else {
                this.spawnIn -= dt;
                if (this.spawnIn <= 0) {
                    this.spawn('healthy', width);
                    this.spawn('fastfood', width);
                    if (this.random() < 0.05) this.spawn('special', width);
                    this.spawnIn = 1;
                }
            }

            for (let i = this.foods.length - 1; i >= 0; i--) {
                const food = this.foods[i];
                food.y += 180 * dt;
                const dx = pose.x - (food.x + food.size / 2);
                const dy = pose.y - (food.y + food.size / 2);
                if (dx * dx + dy * dy < (food.size / 2) ** 2) {
                    this.foods.splice(i, 1);
                    if (food.type === 'healthy') {
                        this.score++;
                        this.onEvent('healthy');
                    } else if (food.type === 'fastfood') {
                        this.lives--;
                        this.onEvent('hurt');
                        if (this.lives <= 0) {
                            this.state = 'over';
                            this.onEvent('over');
                            break;
                        }
                    } else {
                        this.activateSpecial();
                        break;
                    }
                } else if (food.y > height) {
                    this.foods.splice(i, 1);
                }
            }
        }
    }

    if (typeof module !== 'undefined' && module.exports) module.exports = FoodGame;
    else root.FoodGame = FoodGame;
})(typeof globalThis !== 'undefined' ? globalThis : this);
