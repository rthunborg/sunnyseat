# SunnySeat

SunnySeat helps people find outdoor seating in Gothenburg where they are likely to get direct sunlight, now or later in the day.

A weather forecast alone cannot tell you whether a particular terrace sits in the shadow of a nearby building. A sun-position calculation alone cannot tell you whether clouds or rain are blocking the sun. SunnySeat brings those two questions together in a map-based application.

This is an independent project by Rasmus Alestig Thunborg, developed with substantial coding-agent assistance. The application has been deployed, and development continues on data quality, prediction calibration, and operational reliability.

## The idea

Choosing somewhere to sit outside should not require guessing which side of a street will be sunny when you arrive.

The aim is to make it easy to explore venues, understand their sunlight conditions, and compare times. The project focuses on Gothenburg and uses seating-area geometry rather than assuming that every part of a venue receives the same sunlight.

## How it works

SunnySeat combines two separate signals:

1. **Geometric sunlight potential:** solar-position calculations and 2.5D building-shadow modelling estimate where direct sunlight could reach a seating area.
2. **Weather conditions:** cloud and rain information qualify whether that geometric potential is likely to translate into direct sunlight.

The application combines these signals into venue information shown on the map and in a time planner. Persisted geometry and weather snapshots support reads without recalculating every input for each interaction.

An important design principle is to represent uncertainty explicitly. Geometric sun exposure is not itself a promise of sunshine. Missing, stale, or contradictory weather evidence should produce an unknown result rather than an optimistic prediction.

## Technical work

The project brings together:

- Solar-position calculations based on NREL SPA.
- Building and terrain inputs for shadow modelling.
- Geospatial storage and queries using PostgreSQL and PostGIS.
- Met.no weather integration and persisted weather snapshots.
- A map interface and time planner built with Next.js, React, TypeScript, and MapLibre.
- Data preparation and geometry processing, including Python tooling.
- Automated testing with Vitest and Playwright.

The web application is hosted on Vercel, with Supabase providing the database and supporting services.

## My contribution and AI assistance

I initiated the project, defined its intended behaviour, and directed its development using coding agents. My involvement includes requirements, design decisions, reviewing outputs, investigating discrepancies, and refining what the application can reasonably claim from its inputs.

Coding agents have contributed substantially to implementation, testing, documentation, and investigation. This repository should be understood in that context rather than as a record of unaided implementation.

## Status and limitations

SunnySeat is an evolving application. Predictions depend on the quality of seating-area geometry, shadow-caster data, weather forecasts, and update delivery. Deployment does not establish that every prediction is accurate or that every operational failure mode has been resolved.

The repository documents remaining work on calibration, data freshness, and recovery verification. No independently measured accuracy percentage is claimed here.

## Explore the repository

- [Project context](project-context.md): current architecture, interpretation of sunlight results, and known limitations.
- [Application](nextjs-app/).
- [Building and geospatial inputs](building_geodata/).
- [Supporting scripts](scripts/).
- [Technical documentation](docs/).
- [Planning and implementation artifacts](_bmad-output/).

For local development, consult the project context, application documentation, and [agent instructions](AGENTS.md) for the current environment and test requirements. Configuration and credentials are specific to each environment.
