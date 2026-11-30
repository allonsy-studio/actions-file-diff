/**
 * SPDX-License-Identifier: MPL-2.0
 * Copyright 2025 Allons-y Studio
 */

import * as core from "@actions/core";
import { context, getOctokit } from "@actions/github";

import { run } from "./run.js";

// Entry: errors propagate to setFailed at the top level only.
run({ core, context, getOctokit }).catch((error) => {
	core.error(error.stack ?? String(error));
	core.setFailed(error.message);
});
