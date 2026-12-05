use super::{clear, next_random, Box3, Input, Player, SHOT_COOLDOWN_TICKS, SPRINT};
use std::collections::VecDeque;

const NONE: u16 = u16::MAX;

fn point(cell: usize, width: usize, origin: [f32; 2]) -> [f32; 2] {
    [
        origin[0] + (cell % width) as f32 * 2.,
        origin[1] + (cell / width) as f32 * 2.,
    ]
}
fn dist2(a: [f32; 2], b: [f32; 2]) -> f32 {
    (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)
}

pub(super) struct Nav {
    width: usize,
    origin: [f32; 2],
    walkable: Vec<u16>,
    edges: Vec<[u16; 4]>,
    // Reuse host-side pathfinding scratch space across all bots.
    parents: Vec<u16>,
    queue: VecDeque<u16>,
}
impl Nav {
    pub(super) fn new(boxes: &[Box3]) -> Self {
        let floor = boxes[0];
        let origin = [floor.lo[0] + 2., floor.lo[2] + 2.];
        let dimension = |i| {
            ((floor.hi[i] - floor.lo[i]) as usize / 2)
                .saturating_sub(1)
                .max(1)
        };
        let (width, depth) = (dimension(0), dimension(2));
        let cells = width * depth;
        assert!(cells < NONE as usize);
        let traversable = |x: f32, z: f32| {
            [(0., 0.), (0.24, 0.), (-0.24, 0.), (0., 0.24), (0., -0.24)]
                .into_iter()
                .all(|(dx, dz)| clear([x + dx, 0., z + dz], boxes))
        };
        let open: Vec<_> = (0..cells)
            .map(|cell| {
                let [x, z] = point(cell, width, origin);
                traversable(x, z)
            })
            .collect();
        let walkable: Vec<_> = (0..cells).filter(|&i| open[i]).map(|i| i as u16).collect();
        let mut edges = vec![[NONE; 4]; cells];
        for &cell in &walkable {
            let at = cell as usize;
            let [x, z] = point(at, width, origin);
            for (k, (dx, dz)) in [(1isize, 0isize), (-1, 0), (0, 1), (0, -1)]
                .into_iter()
                .enumerate()
            {
                let col = (at % width) as isize + dx;
                let row = (at / width) as isize + dz;
                if !(0..width as isize).contains(&col) || !(0..depth as isize).contains(&row) {
                    continue;
                }
                let next = row as usize * width + col as usize;
                if open[next] && traversable(x + dx as f32, z + dz as f32) {
                    edges[at][k] = next as u16;
                }
            }
        }
        Self {
            width,
            origin,
            walkable,
            edges,
            parents: vec![NONE; cells],
            queue: VecDeque::with_capacity(cells),
        }
    }
    fn nearest(&self, pos: [f32; 2]) -> Option<u16> {
        self.walkable
            .iter()
            .copied()
            .min_by(|&a, &b| dist2(self.point(a), pos).total_cmp(&dist2(self.point(b), pos)))
    }
    fn point(&self, cell: u16) -> [f32; 2] {
        point(cell as usize, self.width, self.origin)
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
                    route.push(self.point(cell));
                    cell = self.parents[cell as usize];
                }
                let start_point = self.point(src);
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
}
impl Bot {
    pub(super) fn new(id: usize, seed: u32) -> Self {
        Self {
            id,
            route: Vec::new(),
            next_plan: id as u32 * 3,
            sight: None,
            shoot_after: 0,
            deaths: 0,
            random: (seed ^ (id as u32 + 1).wrapping_mul(2_654_435_761)).max(1),
        }
    }
    fn jitter(&mut self) -> f32 {
        (next_random(&mut self.random) % 2001) as f32 * 0.001 - 1.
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
                let range = (u - x).hypot(v - z).max(0.05);
                let shooting = tick >= self.shoot_after
                    && bot
                        .last_shot
                        .is_none_or(|shot| tick - shot >= SHOT_COOLDOWN_TICKS);
                let (side, height) = if shooting {
                    // Sample once per shot in arena units, so misses are possible even up close.
                    // A wide shot is more likely at long range and still uses normal hit detection.
                    let miss_rate = 0.30 + (range / 48.).min(1.) * 0.18;
                    if (self.jitter() + 1.) * 0.5 < miss_rate {
                        let sign = if self.jitter() < 0. { -1. } else { 1. };
                        (sign * (0.95 + self.jitter() * 0.25), self.jitter() * 0.34)
                    } else {
                        (self.jitter() * 0.14, self.jitter() * 0.16)
                    }
                } else {
                    (0., 0.)
                };
                return Input {
                    yaw: (u - x).atan2(z - v) + side.atan2(range),
                    pitch: (h - y - 0.40 + height).atan2(range),
                    bits: if shooting { 32 } else { 0 },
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
