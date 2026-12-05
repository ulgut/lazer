use super::{clear, Box3, Input, Player, SPRINT};
use std::collections::VecDeque;

const WIDTH: usize = 79;
const DEPTH: usize = 51;
const CELLS: usize = WIDTH * DEPTH;
const NONE: u16 = u16::MAX;

fn point(cell: usize) -> [f32; 2] {
    [
        (cell % WIDTH) as f32 * 2. - 78.,
        (cell / WIDTH) as f32 * 2. - 50.,
    ]
}
fn dist2(a: [f32; 2], b: [f32; 2]) -> f32 {
    (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)
}

pub(super) struct Nav {
    walkable: Vec<u16>,
    edges: Vec<[u16; 4]>,
    // Reuse host-side pathfinding scratch space across all bots.
    parents: Vec<u16>,
    queue: VecDeque<u16>,
}
impl Nav {
    pub(super) fn new(boxes: &[Box3]) -> Self {
        let traversable = |x: f32, z: f32| {
            [(0., 0.), (0.24, 0.), (-0.24, 0.), (0., 0.24), (0., -0.24)]
                .into_iter()
                .all(|(dx, dz)| clear([x + dx, 0., z + dz], boxes))
        };
        let open: Vec<_> = (0..CELLS)
            .map(|cell| {
                let [x, z] = point(cell);
                traversable(x, z)
            })
            .collect();
        let walkable: Vec<_> = (0..CELLS).filter(|&i| open[i]).map(|i| i as u16).collect();
        let mut edges = vec![[NONE; 4]; CELLS];
        for &cell in &walkable {
            let at = cell as usize;
            let [x, z] = point(at);
            for (k, (dx, dz)) in [(1isize, 0isize), (-1, 0), (0, 1), (0, -1)]
                .into_iter()
                .enumerate()
            {
                let col = (at % WIDTH) as isize + dx;
                let row = (at / WIDTH) as isize + dz;
                if !(0..WIDTH as isize).contains(&col) || !(0..DEPTH as isize).contains(&row) {
                    continue;
                }
                let next = row as usize * WIDTH + col as usize;
                if open[next] && traversable(x + dx as f32, z + dz as f32) {
                    edges[at][k] = next as u16;
                }
            }
        }
        Self {
            walkable,
            edges,
            parents: vec![NONE; CELLS],
            queue: VecDeque::with_capacity(CELLS),
        }
    }
    fn nearest(&self, pos: [f32; 2]) -> Option<u16> {
        self.walkable.iter().copied().min_by(|&a, &b| {
            dist2(point(a as usize), pos).total_cmp(&dist2(point(b as usize), pos))
        })
    }
    fn route(&mut self, start: [f32; 2], goal: [f32; 2], route: &mut Vec<[f32; 2]>) {
        route.clear();
        let (Some(src), Some(dst)) = (self.nearest(start), self.nearest(goal)) else {
            return;
        };
        self.parents.fill(NONE);
        self.queue.clear();
        self.parents[src as usize] = src;
        self.queue.push_back(src);
        while let Some(at) = self.queue.pop_front() {
            if at == dst {
                let mut cell = dst;
                while cell != src {
                    route.push(point(cell as usize));
                    cell = self.parents[cell as usize];
                }
                let start_point = point(src as usize);
                if dist2(start, start_point) > 0.20 {
                    route.push(start_point);
                }
                return;
            }
            for next in self.edges[at as usize] {
                if next != NONE && self.parents[next as usize] == NONE {
                    self.parents[next as usize] = at;
                    self.queue.push_back(next);
                }
            }
        }
    }
}

pub(super) struct Bot {
    pub(super) id: usize,
    route: Vec<[f32; 2]>,
    next_plan: u32,
    sight: Option<usize>,
    shoot_after: u32,
    deaths: u32,
    random: u32,
    error: [f32; 2],
}
impl Bot {
    pub(super) fn new(id: usize) -> Self {
        Self {
            id,
            route: Vec::new(),
            next_plan: id as u32 * 3,
            sight: None,
            shoot_after: 0,
            deaths: 0,
            random: (id as u32 + 1).wrapping_mul(2_654_435_761),
            error: [0.; 2],
        }
    }
    fn jitter(&mut self) -> f32 {
        self.random ^= self.random << 13;
        self.random ^= self.random >> 17;
        self.random ^= self.random << 5;
        (self.random % 2001) as f32 * 0.001 - 1.
    }
    pub(super) fn think(
        &mut self,
        tick: u32,
        players: &[Player],
        boxes: &[Box3],
        nav: &mut Nav,
    ) -> Input {
        let bot = &players[self.id];
        if !bot.active {
            return Input::default();
        }
        let [x, y, z] = bot.pos;
        if self.deaths != bot.deaths {
            self.deaths = bot.deaths;
            self.sight = None;
            self.route.clear();
            self.next_plan = tick;
        }
        let phase = self.id as u32;
        if (tick + phase).is_multiple_of(8) {
            let mut best = 48. * 48.;
            let mut visible = None;
            let eye = [x, y + 1.5, z];
            for (i, other) in players.iter().enumerate() {
                if !other.active || other.team == bot.team || other.safe != 0 {
                    continue;
                }
                let [u, h, v] = other.pos;
                let d = [u - x, h + 1.1 - eye[1], v - z];
                let d2 = d.iter().map(|q| q * q).sum::<f32>();
                if d2 < best && !boxes.iter().any(|b| b.ray(eye, d, 1.).is_some()) {
                    best = d2;
                    visible = Some(i);
                }
            }
            if visible != self.sight {
                self.sight = visible;
                self.shoot_after = tick + 22 + ((self.jitter() + 1.) * 12.) as u32;
            }
        }
        if let Some(i) = self.sight {
            let other = &players[i];
            if other.active && other.safe == 0 {
                let [u, h, v] = other.pos;
                if (tick + phase).is_multiple_of(15) {
                    self.error = [self.jitter() * 0.017, self.jitter() * 0.012];
                }
                return Input {
                    yaw: (u - x).atan2(z - v) + self.error[0],
                    pitch: (h - y - 0.40).atan2((u - x).hypot(v - z)) + self.error[1],
                    bits: if tick >= self.shoot_after { 32 } else { 0 },
                };
            }
        }
        if tick >= self.next_plan {
            self.next_plan = tick + 80 + phase % 17;
            if let Some(enemy) = players
                .iter()
                .filter(|p| p.active && p.team != bot.team)
                .min_by(|a, b| {
                    dist2([a.pos[0], a.pos[2]], [x, z])
                        .total_cmp(&dist2([b.pos[0], b.pos[2]], [x, z]))
                })
            {
                nav.route([x, z], [enemy.pos[0], enemy.pos[2]], &mut self.route);
            } else {
                self.route.clear();
            }
        }
        while self.route.last().is_some_and(|&p| dist2([x, z], p) < 0.12) {
            self.route.pop();
        }
        self.route.last().map_or(
            Input {
                yaw: bot.input.yaw,
                ..Input::default()
            },
            |&[u, v]| Input {
                yaw: (u - x).atan2(z - v),
                pitch: 0.,
                bits: 1 | SPRINT,
            },
        )
    }
}
