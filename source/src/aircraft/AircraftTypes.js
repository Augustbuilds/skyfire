// Per-airframe configuration. Positions are in model space (metres): +Z = nose, +Y = up, -X = right wing.
export const AIRCRAFT = {
  f14: {
    name: 'F-14 Tomcat', file: 'models/f14.glb', length: 19.1,
    nozzles: [[1.5, -0.72, -8.75], [-1.5, -0.72, -8.75]], nozzleRadius: 0.6,
    cockpit: [0, 1.28, 5.95], gun: [0.6, -0.2, 7.5], hitRadius: 8,
    maxThrust: 15, abThrust: 25, mass: 1, rollRate: 3.4, pitchRate: 1.25, yawRate: 0.45,
  },
  f22: {
    name: 'F-22 Raptor', file: 'models/f22.glb', length: 18.9,
    nozzles: [[0.7, -1.15, -6.9], [-0.7, -1.15, -6.9]], nozzleRadius: 0.5, nozzleSquare: true,
    cockpit: [0, 0.42, 6.1], gun: [0.8, -0.6, 3.5], hitRadius: 8,
    maxThrust: 17, abThrust: 28, mass: 1, rollRate: 3.8, pitchRate: 1.4, yawRate: 0.5,
  },
  mig29: {
    name: 'MiG-29 Fulcrum', file: 'models/mig29.glb', length: 17.3,
    nozzles: [[0.85, -1.0, -7.9], [-0.85, -1.0, -7.9]], nozzleRadius: 0.46,
    cockpit: [0, 0.35, 4.3], gun: [0.7, 0.0, 5.0], hitRadius: 7.5,
    maxThrust: 14, abThrust: 23, mass: 1, rollRate: 3.2, pitchRate: 1.2, yawRate: 0.45,
  },
};
