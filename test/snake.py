"""Run Snake in an interactive terminal with python3 snake.py."""

import os
import random
import select
import sqlite3
import sys
import termios
import tty
from contextlib import closing
from pathlib import Path
from time import monotonic

BOARD_SIZE = 16
CELL_WIDTH = 2
MIN_BOARD_SIZE = 6
RECORD_FILE = Path(__file__).with_name(".snake-score.sqlite3")
QUIT = frozenset((b"q", b"Q", "й".encode(), "Й".encode(), b"\x1b"))
ENTER = (b"\n", b"\r")
PAUSE = tuple(key.encode() for key in "pPзЗ")
DIRECTIONS = {}
for keys, direction in (
    ("wWцЦ", (0, -1)),
    ("sSыЫ", (0, 1)),
    ("aAфФ", (-1, 0)),
    ("dDвВ", (1, 0)),
):
    DIRECTIONS.update({key.encode(): direction for key in keys})
for letter, direction in zip(b"ABDC", ((0, -1), (0, 1), (-1, 0), (1, 0))):
    for prefix in (b"\x1b[", b"\x1bO"):
        DIRECTIONS[prefix + bytes([letter])] = direction

DIFFICULTIES = {
    b"1": ("Easy", 1.5),
    b"2": ("Normal", 1.0),
    b"3": ("Hard", 0.7),
}
KEYS = (*DIRECTIONS, *ENTER, *PAUSE, *DIFFICULTIES, *(QUIT - {b"\x1b"}))
MESSAGES = {
    "ready": ("Enter to start | Q quit", "Enter"),
    "playing": ("Arrows / WASD | P pause | Q quit", "P pause"),
    "paused": ("Paused | P resume | Q quit", "Paused: P"),
    "lost": ("Game over | Enter retry | Q quit", "Lost"),
    "won": ("You win! | Enter retry | Q quit", "Won"),
}


def place_food(snake, width, height):
    occupied = set(snake)
    free = [(x, y) for y in range(height) for x in range(width)
            if (x, y) not in occupied]
    return random.choice(free) if free else None


def step(snake, direction, food, width, height):
    x, y = snake[0]
    dx, dy = direction
    head = (x + dx, y + dy)
    x, y = head
    eating = head == food
    body = snake if eating else snake[:-1]
    if not (0 <= x < width and 0 <= y < height) or head in body:
        return None, food
    snake = [head, *body]
    return snake, place_food(snake, width, height) if eating else food


def high_score(points=0):
    """Return the saved record, raising it if the current score is higher."""
    try:
        with closing(sqlite3.connect(RECORD_FILE, timeout=0.1)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS record "
                "(id INTEGER PRIMARY KEY CHECK (id = 1), points INTEGER NOT NULL)"
            )
            db.execute(
                "INSERT INTO record VALUES (1, ?) "
                "ON CONFLICT(id) DO UPDATE SET points = max(points, excluded.points)",
                (points,),
            )
            return db.execute("SELECT points FROM record WHERE id = 1").fetchone()[0]
    except sqlite3.Error:
        return points


class Terminal:
    def __init__(self):
        self.input_fd = sys.stdin.fileno()
        self.output_fd = sys.stdout.fileno()
        self.input = b""
        self.output = []
        self.escape_since = None

    def getmaxyx(self):
        cols, rows = os.get_terminal_size(self.output_fd)
        return rows, cols

    def erase(self):
        self.output.append("\x1b[2J")

    def addstr(self, row, col, text):
        self.output.append(f"\x1b[{row + 1};{col + 1}H{text}")

    def refresh(self):
        if self.output:
            sys.stdout.write("".join(self.output))
            sys.stdout.flush()
            self.output.clear()

    def get_key(self, timeout):
        until = monotonic() + timeout
        while True:
            if self.input:
                for key in KEYS:
                    if self.input.startswith(key):
                        self.input = self.input[len(key):]
                        self.escape_since = None
                        return key
                if not any(key.startswith(self.input) for key in KEYS):
                    self.input = self.input[1:]
                    continue
            remaining = max(0, until - monotonic())
            if self.input == b"\x1b":
                now = monotonic()
                if self.escape_since is None:
                    self.escape_since = now
                escape_wait = self.escape_since + 0.04 - now
                if escape_wait <= 0:
                    self.input = b""
                    self.escape_since = None
                    return b"\x1b"
                remaining = min(remaining, escape_wait)
            if not select.select([self.input_fd], [], [], remaining)[0]:
                return None
            chunk = os.read(self.input_fd, 64)
            if not chunk:
                return b"q"
            self.input += chunk


class Display:
    def __init__(self, screen):
        self.screen = screen
        self.layout = None
        self.cells = {}
        self.labels = {}

    def draw(self, snake, food, width, height, state, best, difficulty):
        rows, cols = self.screen.getmaxyx()
        layout = (rows, cols, width, height)
        top = (rows - height - 4) // 2
        board_width = width * CELL_WIDTH + 2
        left = (cols - board_width) // 2
        if layout != self.layout:
            self.layout = layout
            self.cells.clear()
            self.labels.clear()
            self.screen.erase()
            edge = "+" + "-" * (board_width - 2) + "+"
            self.screen.addstr(top + 1, left, edge)
            self.screen.addstr(top + height + 2, left, edge)
            for y in range(top + 2, top + height + 2):
                self.screen.addstr(y, left, "|")
                self.screen.addstr(y, left + board_width - 1, "|")

        # Keep the frame in place and touch only cells whose contents changed.
        cells = {cell: "o" for cell in snake}
        cells[snake[0]] = "@"
        if food is not None:
            cells[food] = "*"
        for x, y in self.cells.keys() | cells.keys():
            char = cells.get((x, y), " ")
            if char != self.cells.get((x, y), " "):
                self.screen.addstr(top + 2 + y, left + 1 + x * CELL_WIDTH, char * CELL_WIDTH)
        self.cells = cells

        score = len(snake) - 3
        title = f"SNAKE   Score {score}   Best {best}"
        self.label(top, title if len(title) <= cols else f"{score}/{best}", cols)
        message, short = MESSAGES[state]
        if state == "ready":
            message = f"1 Easy / 2 Normal / 3 Hard | {difficulty} | {message}"
            short = f"1/2/3: {difficulty}"
        self.label(top + height + 3, message if len(message) <= cols else short, cols)
        self.screen.refresh()

    def label(self, row, text, cols):
        if self.labels.get(row) == text:
            return
        self.labels[row] = text
        centered = text.center(cols)
        self.screen.addstr(row, 0, centered)


def play(screen):
    display = Display(screen)
    best = high_score()
    difficulty, delay_multiplier = DIFFICULTIES[b"2"]

    while True:
        rows, cols = screen.getmaxyx()
        width = height = min(BOARD_SIZE, (cols - 2) // CELL_WIDTH, rows - 5)
        if width < MIN_BOARD_SIZE:
            display.layout = None
            screen.erase()
            screen.addstr(0, 0, "Resize to 14 x 11 (Q quit)"[:max(0, cols - 1)])
            screen.refresh()
            while screen.getmaxyx() == (rows, cols):
                if screen.get_key(0.1) in QUIT:
                    return
            continue

        snake = [(width // 2 - i, height // 2) for i in range(3)]
        direction = (1, 0)
        pending = None
        food = place_food(snake, width, height)
        state = "ready"
        last_move = 0
        paused_at = 0

        while True:
            rows, cols = screen.getmaxyx()
            if rows < height + 5 or cols < width * CELL_WIDTH + 2:
                break
            score = len(snake) - 3
            if score > best:
                best = high_score(score)
            display.draw(snake, food, width, height, state, best, difficulty)
            delay = max(65, 160 - score * 4) * delay_multiplier / 1000
            deadline = last_move + delay
            timeout = min(0.1, max(0, deadline - monotonic())) if state == "playing" else 0.1
            key = screen.get_key(timeout)
            if key in QUIT:
                return
            if state == "paused":
                if key in PAUSE:
                    state = "playing"
                    last_move += monotonic() - paused_at
                continue
            if state == "playing" and key in PAUSE:
                state = "paused"
                paused_at = monotonic()
                continue
            if state != "playing":
                if state == "ready" and key in DIFFICULTIES:
                    difficulty, delay_multiplier = DIFFICULTIES[key]
                if key in ENTER:
                    if state != "ready":
                        break
                    state = "playing"
                    last_move = monotonic()
                continue

            turn = DIRECTIONS.get(key)
            if pending is None and turn is not None:
                if turn not in (direction, (-direction[0], -direction[1])):
                    pending = turn
            now = monotonic()
            if now < deadline:
                continue
            if pending is not None:
                direction = pending
                pending = None
            last_move = now
            moved, food = step(snake, direction, food, width, height)
            if moved is None:
                state = "lost"
            else:
                snake = moved
                if food is None:
                    state = "won"


def main():
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        raise SystemExit("Run Snake in an interactive terminal.")
    screen = Terminal()
    original = termios.tcgetattr(screen.input_fd)
    try:
        tty.setcbreak(screen.input_fd)
        sys.stdout.write("\x1b[?1049h\x1b[0m\x1b[?25l")
        sys.stdout.flush()
        play(screen)
    except KeyboardInterrupt:
        pass
    finally:
        termios.tcsetattr(screen.input_fd, termios.TCSADRAIN, original)
        sys.stdout.write("\x1b[?25h\x1b[?1049l")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
