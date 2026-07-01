/**
 * Timeline controller — play/pause/scrub through simulation snapshots.
 */
const Timeline = {
    snapshots: [],       // Array of snapshot time ISO strings
    currentIndex: 0,
    playing: false,
    speed: 2,           // Playback speed multiplier
    intervalId: null,
    onTimeChange: null,  // Callback: (index, timeISO) => {}

    init() {
        this.slider = document.getElementById('time-slider');
        this.label = document.getElementById('time-label');
        this.playBtn = document.getElementById('play-btn');
        this.speedSelect = document.getElementById('speed-select');

        this.playBtn.addEventListener('click', () => this.togglePlay());
        this.slider.addEventListener('input', () => {
            this.currentIndex = parseInt(this.slider.value);
            this.updateLabel();
            this._fireChange();
        });
        this.speedSelect.addEventListener('change', (e) => {
            this.speed = parseInt(e.target.value);
            if (this.playing) {
                this.stop();
                this.play();
            }
        });

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
            switch (e.key) {
                case ' ':
                    e.preventDefault();
                    this.togglePlay();
                    break;
                case 'ArrowRight':
                    this.step(1);
                    break;
                case 'ArrowLeft':
                    this.step(-1);
                    break;
                case 'j':
                    this.step(-5);
                    break;
                case 'l':
                    this.step(5);
                    break;
            }
        });
    },

    setSnapshots(times, strikeTime) {
        this.snapshots = times;
        this.strikeTime = strikeTime ? new Date(strikeTime) : new Date();
        this.currentIndex = 0;
        this.slider.max = Math.max(0, times.length - 1);
        this.slider.value = 0;
        this.updateLabel();
    },

    updateLabel() {
        if (this.snapshots.length === 0) {
            this.label.textContent = 'T+0:00';
            return;
        }
        const snapTime = new Date(this.snapshots[this.currentIndex]);
        const diffMs = snapTime - this.strikeTime;
        const diffMin = Math.round(diffMs / 60000);
        const hours = Math.floor(diffMin / 60);
        const mins = diffMin % 60;
        this.label.textContent = `T+${hours}:${String(mins).padStart(2, '0')}`;
    },

    togglePlay() {
        if (this.playing) {
            this.stop();
        } else {
            this.play();
        }
    },

    play() {
        if (this.snapshots.length === 0) return;
        this.playing = true;
        this.playBtn.textContent = '\u23F8'; // Pause symbol

        const intervalMs = Math.max(100, 500 / this.speed);
        this.intervalId = setInterval(() => {
            if (this.currentIndex >= this.snapshots.length - 1) {
                this.stop();
                return;
            }
            this.currentIndex++;
            this.slider.value = this.currentIndex;
            this.updateLabel();
            this._fireChange();
        }, intervalMs);
    },

    stop() {
        this.playing = false;
        this.playBtn.textContent = '\u25B6'; // Play symbol
        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }
    },

    step(n) {
        if (this.snapshots.length === 0) return;
        this.stop();
        this.currentIndex = Math.max(0, Math.min(this.snapshots.length - 1, this.currentIndex + n));
        this.slider.value = this.currentIndex;
        this.updateLabel();
        this._fireChange();
    },

    _fireChange() {
        if (this.onTimeChange && this.snapshots.length > 0) {
            this.onTimeChange(this.currentIndex, this.snapshots[this.currentIndex]);
        }
    },
};
