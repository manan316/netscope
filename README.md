# NetScope: Network Topology Simulator

Semester 5 minor project for **UMJDTT-503, Data Communication and Computer Networks** (University of Jammu). It builds on the listed project *"Analyze routing efficiency in dynamic topologies"*.

Build a network, send packets across it, break links and nodes, and compare how three routing methods and six topologies behave.

**Live site:** https://manan316.github.io/netscope/

## Run it

Double-click `index.html`. It needs only a modern browser: no installation, no internet connection.

If you prefer a local server:

```powershell
python -m http.server 8765 --bind 127.0.0.1
```

Then open `http://localhost:8765`.

## Run the tests

Needs Node.js 18 or newer.

```powershell
node --test
```

## What it does

| Area | Features |
|---|---|
| Topologies | Bus, star, ring, full mesh, tree and hybrid, with 3 to 20 nodes |
| Editing | Add, drag and delete nodes and links; set each delay (1 to 999 ms); randomise delays |
| Routing | Link State, Distance Vector (stepping, split horizon, unreachable limit) and Flooding (time to live) |
| Failures | Break and repair any node or link; routes recalculate |
| Measurements | Delivery, hops, delay, copies sent, setup messages and recovery messages |
| Journey | The route drawn station by station, with arrival time and the reason for each next hop |
| Working | Dijkstra step by step, Distance Vector sums per neighbour, or every flooded copy |
| Weak points | Single nodes and links whose failure splits the network, shaded on the map |
| Comparison | All six topologies in one matrix, each figure with a bar drawn to scale |
| Demo | Five ready-made scenarios, animation speed control, light and dark themes, built-in guide |

## Project structure

```
index.html              page layout
css/styles.css          look, themes, animation
js/engine/graph.js      network model
js/engine/topologies.js topology builders
js/engine/routing.js    Link State, Distance Vector, Flooding
js/engine/analysis.js   reachability, resilience, comparisons
js/engine/insights.js   Dijkstra trace, path legs, weak points, longest journey
js/ui/canvas.js         draws the network (SVG)
js/ui/animator.js       packet animations
js/ui/matrix.js         topology drawings and comparison matrix
js/ui/explain.js        journey line, working tables, weak points
js/ui/app.js            connects the screen to the engine
js/ui/icons.js          icons
tests/                  automated tests for the engine
```

The engine files never touch the screen, so they can be tested on their own.

## How the algorithms work here

**Link State.** Every node knows the whole map and runs Dijkstra's algorithm, minimising total delay. Flooding one link state advertisement in a connected network with V nodes and E links costs `2E - V + 1` messages: the origin sends on all its links, and every other node forwards on all its links but one. After a change, only the nodes whose own links changed send new advertisements.

**Distance Vector.** Each node keeps the last vector heard from each neighbour and applies Bellman-Ford: `cost to D = min over neighbours N of (delay to N + N's cost to D)`. In one round, every node with news sends its vector to all neighbours. A cost at or above the unreachable limit means "unreachable". With split horizon on, a node does not advertise a route back to the neighbour it learned it from.

**Flooding.** A node forwards the first copy it receives on every other link. Later copies are dropped. The time to live limits the number of hops.

## Simplifications to state honestly

- No packet loss, bandwidth, queueing or congestion. Delay is the only link cost.
- No real network traffic: this is a simulation, not sockets or real OSPF or RIP packets.
- The shared bus is modelled as one pseudo-node. It adds no hop, but it takes part in routing messages. Each bus tap has 5 ms delay, so crossing the bus takes 10 ms.
- Distance Vector rounds are synchronous; real routers send at different times.
- Link State recovery counts advertisement flooding only, not database exchange or acknowledgements.
- Distance Vector measures its limit in milliseconds, whereas RIP counts hops (16 means unreachable). A large network with long delays may need a higher limit.

## Viva demo script (about 6 minutes)

1. **Introduce it (30 s).** "A simulator to study how routing efficiency changes with topology and failures."
2. **Send a packet (1 min).** On the start screen press *Send packet*. Follow the journey line on the right, then open *How the route is chosen* and walk through the Dijkstra steps. Open *Weak points* to show where the network is fragile.
3. **Ring failover (1 min).** Load *Ring failover*. It sends, breaks a link on the path, and sends again the long way round.
4. **Shortest path is not fewest hops (30 s).** Load *When the direct link is slower*.
5. **Count to infinity (1.5 min).** Load *Count to infinity*. Press *Step one round* several times, with the *Routing table* tab open, and watch B's cost to C climb. Press *Run until settled*. Turn on *Split horizon*, load the scenario again, and show it settles in a couple of rounds.
6. **Flooding (30 s).** Load *Flooding a mesh*. Mention the duplicate copies.
7. **Compare (1 min).** Press *Compare methods* in the simulator, then open *Compare topologies*. Conclude: a mesh is fast and resilient but expensive; a star is cheap but fragile at the centre; a ring is resilient with long paths.

The **Guide** page in the app has short explanations and likely viva questions.

## Possible future work

Congestion and queueing, packet loss, saving and loading networks, and a model that predicts which link failure would hurt most.
