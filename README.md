# NetScope: Network Topology Simulator

Build a network, send packets across it, break links and nodes, and see exactly why each route was chosen.

**[Open the live app](https://manan316.github.io/netscope/)**

NetScope is a semester 5 minor project for **UMJDTT-503, Data Communication and Computer Networks** (University of Jammu). It builds on the syllabus project *"Analyze routing efficiency in dynamic topologies"*. It is written in plain HTML, CSS and JavaScript, with no frameworks, libraries or build step.

![NetScope home page with a network changing between topologies](docs/screenshots/home.png)

![NetScope simulator showing a hybrid network of nine nodes with the planned journey from A to E](docs/screenshots/simulator.png)

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Using the simulator](#using-the-simulator)
- [Topologies](#topologies)
- [Routing methods](#routing-methods)
- [What is measured](#what-is-measured)
- [Results](#results)
- [How it is built](#how-it-is-built)
- [Using the engine from code](#using-the-engine-from-code)
- [Testing](#testing)
- [Deployment](#deployment)
- [Simplifications](#simplifications)
- [Demo walkthrough](#demo-walkthrough)
- [Future work](#future-work)

## Features

| Area | What you can do |
|---|---|
| **Home** | Watch one network glide between all six topologies, then open any of them in the simulator |
| **Look** | Frosted glass panels in light and dark themes |
| **Topologies** | Generate bus, star, ring, full mesh, tree and hybrid networks with 3 to 20 nodes |
| **Editing** | Add, drag and delete nodes and links (up to 30 nodes), set each delay, or randomise delays |
| **Routing** | Send animated packets using Link State, Distance Vector or Flooding |
| **Failures** | Break and repair any node or link and watch the routes change |
| **Journey** | See the route station by station, with arrival time and the reason for each next hop |
| **Explanations** | Follow Dijkstra step by step, the Distance Vector sums per neighbour, or every flooded copy |
| **Weak points** | Find the single nodes and links whose failure would cut others off |
| **Comparison** | Compare the three routing methods, or all six topologies side by side |
| **Demo** | Five ready-made scenarios, animation speed control, light and dark themes, built-in guide |

## Quick start

**Online:** open <https://manan316.github.io/netscope/>.

**Offline:** download or clone the repository and double-click `index.html`. It needs only a modern browser: no installation and no internet connection.

```bash
git clone https://github.com/manan316/netscope.git
cd netscope
```

**With a local server (optional):**

```bash
python -m http.server 8765 --bind 127.0.0.1
```

Then open <http://localhost:8765>.

## Using the simulator

### The basic loop

The app opens on the **Home** page. Press **Open the simulator** to start.

1. **Build:** click one of the six topology drawings and choose the number of nodes.
2. **Choose a route:** pick a routing method, a source and a destination. The planned route appears before you send.
3. **Send:** press **Send packet** and watch it travel station by station.
4. **Break something:** choose the **Break** tool and click a node or link. The route is recalculated.
5. **Understand it:** use the tabs below the map.

### The tabs below the map

| Tab | What it shows |
|---|---|
| How the route is chosen | The working of the selected routing method |
| Routing table | The next hop and total delay from any node |
| Weak points | Fragile nodes and links, shaded red on the map, with a button to break each |
| Compare methods | All three methods between the same source and destination |
| Event log | A time-stamped record of changes and packets |

![Table of Dijkstra steps showing each node settled and the shorter routes found](docs/screenshots/dijkstra-steps.png)

![Weak points panel with fragile nodes and links shaded red on the map](docs/screenshots/weak-points.png)

### Tools and keyboard shortcuts

| Key | Tool or action |
|---|---|
| `V` | Select and move |
| `N` | Add node (click empty space) |
| `L` | Add link (click two nodes) |
| `B` | Break or repair |
| `D` | Delete tool |
| `Delete` | Delete the selected item |
| `Esc` | Cancel or deselect |

Hover over a node to see its links and delays. Click a link to change its delay.

### Settings and limits

| Setting | Default | Allowed |
|---|---|---|
| Link delay | 10 ms (bus taps 5 ms) | 1 to 999 ms |
| Randomised delays | | 5 to 40 ms |
| Distance Vector unreachable limit | 200 ms | 50 to 5000 ms |
| Flooding time to live | 20 hops | 1 to 64 |
| Animation speed | 1x | 0.25x to 3x |

### Demo scenarios

Load these from the menu in the top bar.

| Scenario | What it shows |
|---|---|
| Count to infinity | A three-node line where Distance Vector is slow to accept that a node is gone |
| Ring failover | A link on the route breaks and the packet goes the other way round the ring |
| When the direct link is slower | Two fast links beat one slow direct link |
| Flooding a mesh | Duplicate copies being created and thrown away |
| Single point of failure | The centre of a star fails |

![Three nodes in a line with a broken link and a routing loop reported](docs/screenshots/count-to-infinity.png)

## Topologies

| Topology | Structure | Strength | Weakness |
|---|---|---|---|
| Bus | All nodes tap into one shared backbone | Cheap and easy to extend | The backbone is a single point of failure |
| Star | All nodes connect to one central node | Any two nodes are at most two hops apart | The centre is a single point of failure |
| Ring | Each node connects to two neighbours in a loop | Survives any single link failure | Paths grow long as the ring grows |
| Full mesh | Every node connects to every other node | Shortest paths and most redundancy | Needs `n(n-1)/2` links |
| Tree | Nodes form a branching hierarchy | Needs few links | A broken link cuts off its whole branch |
| Hybrid | A ring backbone with star branches | Resilient core with cheap edges | Edge nodes depend on one link |

## Routing methods

### Link State

Every node knows the whole map and runs **Dijkstra's algorithm**, minimising total delay. This is the idea behind OSPF.

Flooding one link state advertisement in a connected network with `V` nodes and `E` links costs:

```
messages = 2E - V + 1
```

The origin sends on all its links, and every other node forwards on all its links but one. After a change, only the nodes whose own links changed send new advertisements.

### Distance Vector

No node holds the map. Each node keeps the last vector heard from each neighbour and applies the **Bellman-Ford** rule. This is the idea behind RIP.

```
cost to D = min over neighbours N of (delay to N + N's cost to D)
```

- The protocol runs in rounds. Every node with news sends its vector to all neighbours.
- A cost at or above the unreachable limit means "unreachable".
- With **split horizon** on, a node does not advertise a route back to the neighbour it learned it from.
- With automatic updates off, you can step one round at a time and watch **count to infinity** happen.

### Flooding

A node forwards the first copy it receives on every other link. Later copies are dropped, and a time to live limits the number of hops. No routing tables are needed, and the first copy to arrive has taken the fastest path.

## What is measured

| Measure | Meaning |
|---|---|
| Hops | Links crossed. The shared bus counts as one hop |
| Delay | Sum of the link delays along the path |
| Copies sent | Every copy of the packet that reaches a node |
| Setup messages and rounds | What a method exchanges to build its tables from nothing |
| Recovery messages and rounds | What it exchanges after the most recent change |
| Resilience | Average share of node pairs still connected after any one link breaks |
| Weak points | Single nodes or links whose failure cuts other nodes off from each other |
| Longest journey | Lowest delay between the two nodes furthest apart |

## Results

### Six topologies with eight nodes

| Topology | Links | Average hops | Average delay | Resilience | Weak points | Link State setup | Distance Vector setup |
|---|---|---|---|---|---|---|---|
| Bus | 8 | 1.0 | 10.0 ms | 75.0% | 9 | 72 | 24 |
| Star | 7 | 1.75 | 17.5 ms | 75.0% | 8 | 56 | 21 |
| Ring | 8 | 2.29 | 22.9 ms | 100% | 0 | 72 | 64 |
| Full mesh | 28 | 1.0 | 10.0 ms | 100% | 0 | 392 | 56 |
| Tree | 7 | 2.54 | 25.4 ms | 63.8% | 11 | 56 | 54 |
| Hybrid | 8 | 2.0 | 20.0 ms | 84.4% | 8 | 72 | 37 |

Setup figures are messages needed to build the routing tables from nothing.

![Comparison matrix of the six topologies](docs/screenshots/compare-topologies.png)

### Recovering from a broken ring link

Eight-node ring, link B to C broken, packet sent from A to D. All three methods deliver it the long way round in 5 hops and 50 ms.

| Method | Copies | Setup messages | Setup rounds | Recovery messages | Recovery rounds |
|---|---|---|---|---|---|
| Link State | 5 | 56 | 7 | 14 | 7 |
| Distance Vector | 5 | 74 | 7 | 28 | 6 |
| Flooding | 6 | 0 | 0 | 0 | 0 |

Setup figures here are measured on the ring after the break.

### Count to infinity

In a line A, B, C with link B to C broken, Distance Vector takes **19 more rounds** to conclude that C is unreachable. With split horizon it takes **2**.

### Takeaway

Extra links buy speed and resilience, but cost cabling and, for Link State, routing traffic. A ring survives any single link failure with 8 links. A full mesh is also the fastest, but needs 28.

## How it is built

The routing **engine** never touches the page, so the same files run in the browser and in the tests. One controller holds the application state and connects the engine to the screen.

```mermaid
flowchart TD
    page["index.html and styles.css"] <--> app["app.js (controller)"]
    app --> draw["canvas.js, animator.js<br/>map and packets"]
    app --> explain["explain.js, matrix.js<br/>journey, working, tables"]
    app --> home["home.js<br/>home page"]
    app <--> engine
    subgraph engine["Engine (no screen code)"]
        graphjs["graph.js"]
        topo["topologies.js"]
        routing["routing.js"]
        analysis["analysis.js"]
        insights["insights.js"]
    end
    tests["tests/ (node --test)"] --> engine
```

### Project structure

```
index.html                page layout
css/styles.css            glass styling, light and dark themes, animation
js/engine/graph.js        network model
js/engine/topologies.js   topology builders
js/engine/routing.js      Link State, Distance Vector, Flooding
js/engine/analysis.js     reachability, resilience, comparisons
js/engine/insights.js     Dijkstra trace, path legs, weak points, longest journey
js/ui/app.js              connects the screen to the engine
js/ui/home.js             home page animation and scroll reveals
js/ui/canvas.js           draws the network in SVG
js/ui/animator.js         packet animations
js/ui/explain.js          journey line, working tables, weak points
js/ui/matrix.js           topology drawings and comparison matrix
js/ui/icons.js            inline icons
tests/                    automated tests for the engine
docs/screenshots/         images used in this README
```

The scripts are ordinary (not ES modules) so that the page works when opened straight from disk. Each one attaches to a single global object, `NetSim`.

### Data model

| Object | Fields |
|---|---|
| Network | `nodes`, `links`, `seq` |
| Node | `id`, `label`, `x`, `y`, `kind` (`router` or `bus`), `up` |
| Link | `id`, `a`, `b`, `delay`, `up` |
| Route | `delivered`, `path`, `delay`, `hops`, `copies`, `stoppedAt`, `reason` |

When a route fails, `reason` is one of `no-route`, `loop`, `beyond-limit`, `endpoint-down` or `ttl`.

## Using the engine from code

The engine can be used from Node.js without a browser. Save this in the project folder as `example.js` and run `node example.js`.

```js
require('./js/engine/graph.js');
require('./js/engine/topologies.js');
require('./js/engine/routing.js');
require('./js/engine/analysis.js');
require('./js/engine/insights.js');
const N = globalThis.NetSim;

const net = N.buildTopology('ring', 8);
const [a, b, c, d] = net.nodes;

const first = N.linkStateRoute(net, a.id, d.id);
console.log(first.delivered, first.hops, first.delay); // true 3 30

N.findLink(net, b.id, c.id).up = false; // break link B to C
const second = N.linkStateRoute(net, a.id, d.id);
console.log(second.path.map((id) => N.getNode(net, id).label).join(' > ')); // A > H > G > F > E > D
console.log(second.delay); // 50
```

### Main functions

| Function | Purpose |
|---|---|
| `buildTopology(type, count)` | Create a network. `type` is `bus`, `star`, `ring`, `mesh`, `tree` or `hybrid` |
| `createNetwork()`, `addNode()`, `addLink()`, `removeNode()`, `removeLink()` | Build or edit a network by hand |
| `linkStateRoute(net, src, dst)` | Route with Dijkstra |
| `linkStateTable(net, id)` | Routing table of one node |
| `createDistanceVector(net, options)` | A live protocol with `step()`, `run()`, `sync()`, `table()`, `route()` and `explain()` |
| `flood(net, src, dst, ttl)` | Flood a packet and return every copy |
| `networkStats(net)`, `resilience(net)` | Health and resilience figures |
| `compareMethods(net, src, dst, options)` | All three methods on one network |
| `compareTopologies(count)` | All six topologies at one size |
| `dijkstraTrace(net, src)`, `weakPoints(net)`, `widestPair(net)` | Explanations and fragility analysis |

## Testing

The engine is tested with the test runner built into Node.js (version 18 or newer). There is nothing to install.

```bash
node --test
```

| File | Tests | What is checked |
|---|---|---|
| `tests/graph.test.js` | 8 | Labels, limits, invalid input, broken parts |
| `tests/topologies.test.js` | 3 | Link counts, connectivity, node-count limits |
| `tests/routing.test.js` | 16 | Shortest paths, rerouting, count to infinity, flooding |
| `tests/analysis.test.js` | 6 | Resilience, method and topology comparison |
| `tests/insights.test.js` | 9 | Dijkstra trace, weak points, longest journey |

The screens have no automated tests. They were checked by hand in a Chromium-based browser and in Microsoft Edge.

## Deployment

The site is served by **GitHub Pages** from the root of the `main` branch. Pushing to `main` updates it within a few minutes. The empty `.nojekyll` file tells GitHub to publish the files as they are.

To host your own copy, fork the repository, then open **Settings**, **Pages**, choose **Deploy from a branch**, and select `main` and `/ (root)`.

## Simplifications

NetScope is a teaching simulation. Keep these in mind:

- No real network traffic: it does not use sockets or real OSPF or RIP packets.
- Delay is the only link cost. Packet loss, bandwidth, queueing and congestion are not modelled.
- The shared bus is modelled as one pseudo-node. It adds no hop, but takes part in routing messages. Crossing it takes 10 ms (two 5 ms taps).
- Distance Vector rounds are synchronous; real routers send at different times.
- Link State recovery counts advertisement flooding only, not database exchange or acknowledgements.
- The Distance Vector limit is measured in milliseconds, whereas RIP counts hops (16 means unreachable). A large network with long delays may need a higher limit.
- The ring passes data in both directions. A classic token ring is one-way.

## Demo walkthrough

About six minutes.

1. **Introduce it (30 s).** A simulator to study how routing efficiency changes with topology and failures.
2. **Send a packet (1 min).** From the Home page press **Open the simulator**, then **Send packet**. Follow the journey line, then open **How the route is chosen** and walk through the Dijkstra steps. Open **Weak points** to show where the network is fragile.
3. **Ring failover (1 min).** Load the scenario. It sends, breaks a link on the path, and sends again the long way round.
4. **Shortest path is not fewest hops (30 s).** Load **When the direct link is slower**.
5. **Count to infinity (1.5 min).** Load the scenario. With the **Routing table** tab open, press **Step one round** several times and watch B's cost to C climb. Press **Run until settled**. Turn on **Split horizon**, load the scenario again, and show that it settles in a couple of rounds.
6. **Flooding (30 s).** Load **Flooding a mesh** and point out the duplicate copies.
7. **Compare (1 min).** Press **Compare methods**, then open **Compare topologies** and state the trade-off between cost, speed and resilience.

The **Guide** page inside the app has short explanations and likely viva questions.

## Future work

- Model bandwidth, queueing and congestion control.
- Add random packet loss and acknowledgements.
- Save and load network designs.
- Compare the results with the same topologies in NS3.
- Predict which link failure would cause the most harm.

## Author

[manan316](https://github.com/manan316), B.Tech (Artificial Intelligence and Mathematical Innovations), University of Jammu.
