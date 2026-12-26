(function (root) {
    'use strict';

    const LEVELS = [
        { minScore: 0, name: 'Primeira dentada', interval: 1.15, speed: 155 },
        { minScore: 10, name: 'Boa mistura', interval: 0.98, speed: 175 },
        { minScore: 24, name: 'Prato colorido', interval: 0.84, speed: 195 },
        { minScore: 42, name: 'Chef de equilíbrio', interval: 0.72, speed: 215 }
    ];
    const GROUPS = ['Fruta', 'Vegetais', 'Proteína', 'Cereais'];
    const BELLY_MAX = 100;
    const BELLY_GAIN = 25;
    const BELLY_SHRINK_HEALTHY = 6;
    const BELLY_SHRINK_VARIED = 14;
    const BELLY_SHRINK_PLATE = 28;
    const BELLY_SHRINK_SPECIAL = 20;
    const POWER_MAX = 100;
    const POWER_GAIN_HEALTHY = 20;
    const POWER_GAIN_PLATE = 40;

    class FoodGame {
        constructor(random = Math.random, onEvent = () => {}) {
            this.random = random;
            this.onEvent = onEvent;
            this.reset();
        }

        get level() {
            return LEVELS.reduce((level, entry, index) => this.score >= entry.minScore ? index : level, 0);
        }

        get bellyRatio() {
            return Math.min(1, Math.max(0, this.belly / BELLY_MAX));
        }

        get powerRatio() {
            return Math.min(1, Math.max(0, this.powerCharge / POWER_MAX));
        }

        get powerReady() {
            return this.state === 'playing' && this.specialLeft <= 0 && this.powerCharge >= POWER_MAX;
        }

        get lives() {
            if (this.state === 'over' || this.belly >= BELLY_MAX) return 0;
            return Math.ceil((BELLY_MAX - this.belly) / BELLY_GAIN);
        }

        reset() {
            this.foods = [];
            this.score = 0;
            this.belly = 0;
            this.powerCharge = POWER_MAX;
            this.burst = false;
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

        activateSpecial(source = 'apple') {
            if (this.state !== 'playing') return false;
            if (source === 'arms') {
                if (!this.powerReady) return false;
                this.powerCharge = 0;
            }
            const beforeBelly = this.belly;
            this.belly = Math.max(0, this.belly - BELLY_SHRINK_SPECIAL);
            this.specialLeft = 10;
            this.foods = this.foods.filter(f => f.type !== 'fastfood');
            this.rainIn = 0;
            this.onEvent('special', { source, shrank: beforeBelly - this.belly, belly: this.belly });
            return true;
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
                        const isNewGroup = !this.plate.has(food.variant);
                        const shrinkAmount = isNewGroup ? BELLY_SHRINK_VARIED : BELLY_SHRINK_HEALTHY;
                        const beforeBelly = this.belly;
                        this.score++;
                        this.belly = Math.max(0, this.belly - shrinkAmount);
                        this.plate.add(food.variant);
                        if (this.specialLeft <= 0) {
                            this.powerCharge = Math.min(POWER_MAX, this.powerCharge + POWER_GAIN_HEALTHY);
                        }
                        this.onEvent('healthy', {
                            isNewGroup,
                            variant: food.variant,
                            shrank: beforeBelly - this.belly,
                            belly: this.belly
                        });
                        if (this.plate.size === GROUPS.length) {
                            const plateBeforeBelly = this.belly;
                            this.score += 4;
                            this.platesCompleted++;
                            this.plate.clear();
                            this.belly = Math.max(0, this.belly - BELLY_SHRINK_PLATE);
                            if (this.specialLeft <= 0) {
                                this.powerCharge = Math.min(POWER_MAX, this.powerCharge + POWER_GAIN_PLATE);
                            }
                            this.onEvent('plate', {
                                shrank: plateBeforeBelly - this.belly,
                                belly: this.belly
                            });
                        }
                        if (this.level > oldLevel) this.onEvent('levelUp');
                    } else if (food.type === 'fastfood') {
                        this.belly = Math.min(BELLY_MAX, this.belly + BELLY_GAIN);
                        this.onEvent('hurt', { belly: this.belly, ratio: this.bellyRatio });
                        if (this.belly >= BELLY_MAX) {
                            this.burst = true;
                            this.state = 'over';
                            this.onEvent('burst', { belly: this.belly });
                            this.onEvent('over', { burst: true });
                            break;
                        }
                    } else {
                        this.activateSpecial('apple');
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
    FoodGame.BELLY_MAX = BELLY_MAX;
    FoodGame.BELLY_GAIN = BELLY_GAIN;
    FoodGame.BELLY_SHRINK_HEALTHY = BELLY_SHRINK_HEALTHY;
    FoodGame.BELLY_SHRINK_VARIED = BELLY_SHRINK_VARIED;
    FoodGame.BELLY_SHRINK_PLATE = BELLY_SHRINK_PLATE;
    FoodGame.BELLY_SHRINK_SPECIAL = BELLY_SHRINK_SPECIAL;
    FoodGame.POWER_MAX = POWER_MAX;
    if (typeof module !== 'undefined' && module.exports) module.exports = FoodGame;
    else root.FoodGame = FoodGame;
})(typeof globalThis !== 'undefined' ? globalThis : this);
