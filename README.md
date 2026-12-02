# YOS — YAFRA Operating System (v2.0)
> Integrated Enterprise Operations, Project Management, and Geotechnical Engineering Execution Platform for **YAFRA Engineering Solutions Plc**, Addis Ababa, Ethiopia.

---

## 🏗️ Architecture & Modules

YOS is built as a modular enterprise system uniting Civil Geotechnical Site Operations, Mechanical Equipment Maintenance, Corporate Governance, and Financial Accounting into an automated single pane of glass:

- **Frontend (`yos-web`)**: Next.js 14 App Router, TypeScript, Tailwind CSS, Lucide Icons, PWA Offline Service Worker (Cache v2 Network-First) running on port `3000`.
- **Backend (`yos-core`)**: Express.js REST API, Prisma ORM, JWT 11-Tier Role-Based Access Control, SQLite / MySQL (dual support) running on port `3001`.
- **One-Click Startup Scripts**: Native `.bat` for Windows, `.sh` for Linux/macOS, and `docker-compose.yml` for containerized deployment with MySQL.

---

## 🚀 One-Click Startup

### Option 1: Native Windows Quickstart (Recommended)
Double-click `start_yos.bat` or run in Command Prompt:
```cmd
start_yos.bat
```
The launcher checks for Node.js 18+ and npm, temporarily adds Node.js to its own `PATH`, installs missing packages, prepares the selected database, builds both apps, starts the API (:3001) and web portal (:3000), checks that they respond, and opens `http://localhost:3000`.

SQLite is the default and uses `yos-core\prisma\yos_dev.db`; a new SQLite database is initialized with demo data once. MySQL mode requires a reachable database and connection URL. Only confirm the seed prompt for an empty MySQL database.

### Option 2: Linux / macOS
```bash
chmod +x start_yos.sh
./start_yos.sh
```

### Option 3: Docker & MySQL
Double-click `start_yos_docker.bat` or run:
```cmd
docker-compose up -d --build
```

---

## 🔑 Demo Accounts & 11-Tier Role Clearance Matrix

All demo accounts use the standard password: `Yafra2026!`

| Hierarchy Level | Username | Full Name / Title | Operational Wing | Clearance & Authority Scope |
|---|---|---|---|---|
| **Level 11** | `admin` | System Administrator | CENTRAL | Full system unrestricted access, User CRUD, Role CRUD, DB Backups |
| **Level 10** | `finance1` | Sara Hailu (Finance Head) | CENTRAL | Commercial, Budget, Financial Sign-Off, All Project Audits |
| **Level 9** | `md` | Managing Director | CENTRAL | Commercial, Multi-Project Executive, Full Operational Oversight |
| **Level 8** | `gm` | General Manager | CENTRAL | Operations Oversight, Requisitions &gt; ETB 100,000 |
| **Level 7** | `td` | Technical Director | CENTRAL | Geotechnical Approvals, Boreholes, Anchor Testing, Tech Specs |
| **Level 6** | `mech_mgr` | Mechanical Fleet Manager | MECH | Rig & Equipment Telematics, PM Scheduling, Work Orders, Store |
| **Level 5** | `civil_mgr` | Civil Operations Manager | CIVIL | Site Diary Reviews, Piling Progress, Requisitions &le; ETB 25,000 |
| **Level 3** | `pm_kazanchis` | Alemayehu Tadesse (PM) | CIVIL | Site Project Planning, WBS, S-Curves, Budget Monitoring |
| **Level 2** | `site_eng1` | Dawit Bekele (Site Engineer) | CIVIL | Daily Diary Submission, Stratigraphy Logging, Pull-Out Records |
| **Level 1** | `foreman1` | Tewodros Girma (Foreman) | CIVIL | Field Shift Logging, Direct Crew Production |

## Approval Workflows

- **Daily reports:** The default project route is Project Manager → Civil Operations Manager → Technical Director. Each role must approve before the report advances; the last approval completes it. Routes are configurable per project and versioned, so submissions already in progress keep their original route.
- **Incentives:** Site Engineers can submit employee-specific activity quantities for assigned project staff. Rates come from the configured incentive-rate table. The first approver records the performance appraisal, then each configured role approves in order. The default first approver is the Project Manager; administrators can configure the route per project.
- **Administration:** Users, Roles & Permissions, Approval Limits, Report Workflow, and Incentive Workflow are grouped in the Administration sub-navigation. Permission groups can be searched and expanded to edit scoped grants.

## Managed Turnover Reporting

The Turnover Reporting module compiles approved daily reports into daily, Monday–Sunday weekly, monthly, and yearly views. Report dates—not the stored week number—determine period membership. If several revisions exist for one date, only the latest approved revision is included; drafts, submitted reports, and rejected reports are excluded.

Project rate cards can be managed by users granted **Turnover Reporting → Update**. Configure rates for manpower (`ETB/hour`), production activities, construction materials, and consumables. Equipment costs use the project's equipment rate overrides or the configured equipment master rates. Turnover values are not estimated: unconfigured rates are left blank and reported as missing inputs. Subcontract, accommodation, petty-cash, and other indirect cost categories use recorded actual expenses; missing categories are flagged instead of silently treated as known costs. The workbook calculates the template's 10% overhead against executed work value and shows period, previous-to-date, and cumulative figures.

The workbook export includes the seven weekday sheets plus `WEEKLY TURNOVER` and `REPORT SUMMARY` for weekly reports. Daily exports include the corresponding day sheet and summaries; monthly and yearly exports include period, cost, production, manpower, and material detail sheets. Apply schema changes by changing to `yos-core` and running `npm run prisma:push` before starting an upgraded deployment.

Turnover API routes:

- `GET /api/turnover/:projectId/period/:period?date=YYYY-MM-DD`
- `GET /api/turnover/:projectId/rates` and `PUT /api/turnover/:projectId/rates`
- `GET /api/turnover/:projectId/expenses?period=...&date=YYYY-MM-DD` and `PUT /api/turnover/:projectId/expenses`
- `GET /api/export/turnover/:projectId/period/:period/excel?date=YYYY-MM-DD`

Run the turnover verification only against a disposable SQLite database clone. The test requires `YOS_DATABASE_URL` to point to a database filename containing `turnover-test`.


---

## 🛡️ Security Features
- **Strict SoD (Separation of Duties)**: No self-approval of procurement requisitions.
- **Threshold Escalation**: Requisitions automatically route according to monetary limits (Level 5 &le;25k, Level 6 &le;50k, Level 8 &le;100k, Level 9/10 &gt;100k).
- **JWT Authentication**: 8-hour token expiration with signed cryptographic payload.
- **Audit Logging**: Immutable audit logging for all critical operations, logins, user modifications, and budget adjustments.
