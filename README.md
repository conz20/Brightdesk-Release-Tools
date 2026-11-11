# Brightdesk Release-Tools

## Repository purpose

Release engineering, reproducible packaging audits, manifest generation, checksums, notices, and cross-platform verification for Brightdesk.

## Current status

Bootstrap scope recorded; release audit tooling is under development on the existing draft pull request.

## Immediate engineering goals

Implement deterministic release manifests, expected-artifact validation, checksum comparison, licensing/notices checks, and actionable audit reports.

## Scope and safety boundaries

Release tooling must verify Windows, macOS, and Linux outputs without silently publishing, deploying, tagging, or bypassing approval gates.

## Supported development platforms

Brightdesk customer software is desktop-only: Windows, macOS, and Linux. This repository does not create Android, iPhone, iPad, or other mobile editions.

## Contribution and completion standard

Work is developed on a feature branch and reviewed through a pull request. Do not merge unverified changes or bypass required checks. Keep tests, documentation, and implementation aligned. Mark work complete only when the relevant current commit has passed its required verification.

## Brightdesk portfolio

This repository is part of the Brightdesk engineering portfolio. The customer suite contains exactly ten products: Pages, Sheets, Decks, Notes, Database, Forms, Lists, Planner, To Do, and Workspace. Brightdesk-AI and shared engineering repositories are not additional customer products.
