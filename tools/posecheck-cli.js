#!/usr/bin/env node

'use strict';

const fs = require('fs');
const path = require('path');

const PC = require('../public/js/pose/posecheck.js');
const { runCheck } = require('../lib/posecheck-api.js');

/**
 * Parses command line arguments.
 * @param {string[]} argv - The process.argv array (without node).
 * @returns {{ pose: string|null, keypoints: string|null, out: string|null, tol: number, yaw: number, pitch: number, strict: boolean }} Parsed flags.
 */
function parseFlags(argv) {
  const flags = {
    pose: null,
    keypoints: null,
    out: null,
    tol: 20,
    yaw: 0,
    pitch: 0,
    strict: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (key === 'pose') {
        if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
          flags.pose = argv[++i];
        } else {
          throw new Error(`unknown flag ${arg}`);
        }
      } else if (key === 'keypoints') {
        if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
          flags.keypoints = argv[++i];
        } else {
          throw new Error(`unknown flag ${arg}`);
        }
      } else if (key === 'out') {
        if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
          flags.out = argv[++i];
        } else {
          throw new Error(`unknown flag ${arg}`);
        }
      } else if (key === 'tol') {
        if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
          flags.tol = Number(argv[++i]);
        } else {
          throw new Error(`unknown flag ${arg}`);
        }
      } else if (key === 'yaw') {
        if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
          flags.yaw = Number(argv[++i]);
        } else {
          throw new Error(`unknown flag ${arg}`);
        }
      } else if (key === 'pitch') {
        if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
          flags.pitch = Number(argv[++i]);
        } else {
          throw new Error(`unknown flag ${arg}`);
        }
      } else if (key === 'strict') {
        // --strict takes no value
        flags.strict = true;
      } else {
        throw new Error(`unknown flag ${arg}`);
      }
    }
  }

  return flags;
}

/**
 * Reads and parses a JSON file.
 * @param {string} file - Path to the file.
 * @returns {any} Parsed JSON object.
 */
function readJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`cannot read ${file}: ${e.message}`);
  }
}

/**
 * Main entry point for the CLI tool.
 * @param {string[]} argv - Command line arguments.
 * @param {Object} io - I/O helpers { out: (s:string)=>void, err: (s:string)=>void }.
 * @returns {number} Exit code (0, 1, or 2).
 */
function main(argv, io = { out: s => process.stdout.write(s), err: s => process.stderr.write(s) }) {
  let flags;
  try {
    flags = parseFlags(argv);
  } catch (e) {
    io.err(`error: ${e.message}\n`);
    return 1;
  }

  // Check required flags
  if (!flags.pose || !flags.keypoints) {
    io.err(`error: --pose and --keypoints are required.\n`);
    return 1;
  }

  // Read pose file
  let pose;
  try {
    pose = readJSON(flags.pose);
  } catch (e) {
    io.err(`error: ${e.message}\n`);
    return 1;
  }

  // Handle saved pose format ({id, pose})
  if (pose.version !== 1 && pose.pose) {
    pose = pose.pose;
  }

  // Read keypoints file
  let detected;
  try {
    detected = readJSON(flags.keypoints);
  } catch (e) {
    io.err(`error: ${e.message}\n`);
    return 1;
  }

  // Validate OpenPose format
  try {
    detected = PC.fromOpenPose(detected);
  } catch (e) {
    io.err(`error: ${e.message}\n`);
    return 1;
  }

  // Validate tol
  if (!Number.isFinite(flags.tol) || flags.tol < 1 || flags.tol > 90) {
    io.err(`error: --tol must be a number of degrees from 1 to 90.\n`);
    return 1;
  }

  // Run check
  const r = runCheck(pose, detected, {
    view: { yaw: flags.yaw, pitch: flags.pitch },
    tol: flags.tol,
    strict: flags.strict,
  });

  // Prepare output
  const report = {
    pass: r.pass,
    worst: r.check.worst,
    bones: r.check.bones,
    ops: r.suggestion ? r.suggestion.ops : [],
    regions: r.regions,
  };

  // Write report to stdout
  io.out(JSON.stringify(report, null, 2) + '\n');

  // Write suggestion to file if requested and available
  if (flags.out && r.suggestion) {
    try {
      fs.writeFileSync(flags.out, JSON.stringify(r.suggestion.pose, null, 2) + '\n');
      io.err(`wrote ${flags.out}\n`);
    } catch (e) {
      io.err(`error: cannot write ${flags.out}: ${e.message}\n`);
      return 1;
    }
  }

  // Return exit code
  return r.pass ? 0 : 2;
}

// Export for testing and module usage
module.exports = { main };

// Run if executed directly
if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
