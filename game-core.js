(function (root) {
    'use strict';

    const LEVELS = [
        { minScore: 0, name: 'Primeira dentada', interval: 1.15, speed: 155 },
        { minScore: 10, name: 'Boa mistura', interval: 0.98, speed: 175 },
        { minScore: 24, name: 'Prato colorido', interval: 0.84, speed: 195 },
        { minScore: 42, name: 'Chef de equilíbrio', interval: 0.72, speed: 215 }
    ];
    const GROUPS = ['Fruta', 'Vegetais', 'Proteína', 'Cereais'];

    class FoodGame {
        constructor(random = Math.random, onEvent = () => {}) {
            this.random = random;
            this.onEvent = onEvent;
            this.reset();
        }

        get level() {
            return LEVELS.reduce((level, entry, index) => this.score >= entry.minScore ? index : level, 0);
        }

        reset() {
            this.foods = [];
            this.score = 0;
            this.lives = 3;
            this.state = 'ready';
            this.plate = new Set();
            this.platesCompleted = 0;
            this.specialLeft = 0;
            this.spawnIn = 0;
            this.rainIn = 0;
        }

        start() {
            if (this.state !== 'ready') return;
            this.state = 'playing';
            this.onEvent('start');
        }

        spawn(type, width) {
            if (this.foods.length >= 24) return false;
            const size = type === 'special' ? 78 : 56;
            for (let attempt = 0; attempt < 10; attempt++) {
                const x = this.random() * Math.max(0, width - size);
                if (this.foods.some(f => Math.hypot(x + size / 2 - (f.x + f.size / 2), f.y + f.size / 2) < 80)) continue;
                let variant = Math.floor(this.random() * (type === 'healthy' ? GROUPS.length : 3));
                if (type === 'healthy' && this.plate.size && this.random() < 0.65) {
                    const missing = GROUPS.map((_, i) => i).filter(i => !this.plate.has(i));
                    if (missing.length) variant = missing[Math.floor(this.random() * missing.length)];
                }
                this.foods.push({ x, y: -size, size, type, variant });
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
            const wasSpecial = this.specialLeft > 0;
            this.specialLeft = Math.max(0, this.specialLeft - dt);
            if (wasSpecial && this.specialLeft === 0) this.onEvent('specialEnd');
            const difficulty = LEVELS[this.level];

            if (this.specialLeft > 0) {
                this.rainIn -= dt;
                if (this.rainIn <= 0) {
                    this.spawn('healthy', width);
                    this.rainIn = 0.35;
                }
            } else {
                this.spawnIn -= dt;
                if (this.spawnIn <= 0) {
                    this.spawn('healthy', width);
                    this.spawn('fastfood', width);
                    if (this.level >= 2 && this.random() < 0.35) this.spawn('fastfood', width);
                    if (this.random() < 0.05) this.spawn('special', width);
                    this.spawnIn = difficulty.interval;
                }
            }

            for (let i = this.foods.length - 1; i >= 0; i--) {
                const food = this.foods[i];
                food.y += difficulty.speed * dt;
                const dx = pose.x - (food.x + food.size / 2);
                const dy = pose.y - (food.y + food.size / 2);
                if (dx * dx + dy * dy < (food.size / 2) ** 2) {
                    this.foods.splice(i, 1);
                    if (food.type === 'healthy') {
                        const oldLevel = this.level;
                        this.score++;
                        this.plate.add(food.variant);
                        this.onEvent('healthy');
                        if (this.plate.size === GROUPS.length) {
                            this.score += 4;
                            this.platesCompleted++;
                            this.plate.clear();
                            this.onEvent('plate');
                        }
                        if (this.level > oldLevel) this.onEvent('levelUp');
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

    FoodGame.LEVELS = LEVELS;
    FoodGame.GROUPS = GROUPS;
    if (typeof module !== 'undefined' && module.exports) module.exports = FoodGame;
    else root.FoodGame = FoodGame;
})(typeof globalThis !== 'undefined' ? globalThis : this);
