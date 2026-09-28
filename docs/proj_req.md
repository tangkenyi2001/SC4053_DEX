1 General Information
In the Development Project, you are expected to design and develop a decentralized Application
(dApp) using tokens and smart contracts on Ethereum. This is a group activity (2–3 students per
team) and accounts for 35% of the total course marks. Single-member groups will need explicit
permission from the course coordinator.
2 AI Integration and AI Audit Report
To reflect modern software engineering practices, students are permitted and encouraged to
utilize AI agents, specialized coding tools, and Large Language Models (LLMs) to assist in
architecting, coding, testing, and auditing their dApps. However, submitting only code is no
longer sufficient. You must critically review the AI-generated applications and address potential
issues, either manually or with AI assistance.
Along with your code submission, your team is required to submit an accompanying AI
Audit Report.
2.1 AI Audit Report Required Sections
Your report must include the following sections:
1. Initial Specification & System Scope: A description of the core requirements, smart
contract logic, and UI features you intended to build before engaging AI tools.
2. Development Methodology & AI Tooling Infrastructure: A detailed breakdown of
your development workflow and the toolchain used, including:
• The AI coding assistants, IDE plugins, or agentic tools utilized (e.g., Claude Code,
Kiro, Cursor, GitHub Copilot).
• Any custom AI agents, automated scripts, specification files (spec.md, design
blueprints), or LLM workflows constructed by your team to aid in contract generation,
front-end binding, or automated testing.
1
SC4053 Blockchain Technology AY2026-2027 Semester 1
• How AI was integrated into your team’s division of labor and decision-making
process.
3. Specification Engineering & Prompt Logs: How requirements were communicated to
AI tools:
• Formal specification files written for AI coding tools/agents.
• Representative prompt chains, iterations, and context windows provided during
generation.
4. AI-Generated Architecture: An overview of the structural design, contract interfaces,
and state management initially proposed by the AI tools/agents.
5. Problems Discovered & Vulnerability Analysis: A comprehensive inventory of bugs, security vulnerabilities (e.g., reentrancy, access control flaws, integer/math issues, unhandled
gas limits), inefficiencies, or logic errors found in the AI’s generated output.
6. Validation Process & Testing Strategy: The methods (e.g., unit testing suites like
Foundry/Hardhat, static analysis tools like Slither, manual code review, testnet simulation)
used to test and validate the AI-assisted codebase.
7. Improvements & Refinements: Functional additions, architectural modifications, and
code optimizations made beyond the base AI output.
8. Lessons Learned: Your team’s critical evaluation of the AI tools and methodology used—
highlighting where AI excelled, where it failed, and recommendations for future AI-driven
dApp development.
2.2 Major Issue Breakdown Format
For every major issue or security vulnerability discovered in the AI-generated architecture or
codebase, students must provide a detailed breakdown covering:
1. Why AI made the mistake: (e.g., hallucinated deprecated Solidity syntax, misunderstood
state variable scoping across transactions, lacked context on reentrancy attack vectors,
misconfigured front-end web3 provider states).
2. Why it is problematic: The potential real-world impact (e.g., risk of drainable funds,
stuck/bricked tokens, unauthorized admin privilege escalation, inaccurate price calculation).
3. How they fixed it: The specific code refactoring, manual adjustments, or re-prompting/spec
updates implemented to resolve the flaw.
4. Evidence the fix works: Proof of resolution (e.g., passing unit test execution logs, Slither
security check outputs, transaction hashes on testnets, state validation screenshots).
2
SC4053 Blockchain Technology AY2026-2027 Semester 1
3 Development Resources
There are several online resources (articles, videos, tutorials) to help you with development of
dApps on Ethereum. Feel free to consult any online resource. We have put together a set of
selected resources in the following GitHub repository:
• BlockchainCourseNTU GitHub Repository: https://github.com/BlockchainCourseNTU/
resource/
– Check the Quick Access links at the repo to find the main resources quickly.
– Check the hello-dapp page for a detailed introduction to dApp development.
– Make sure your system is ready with all necessary prerequisites installed.
– Check the basic and advanced Solidity syntax on the repo before you begin.
• How does Ethereum work, anyway? by Preethi Kasireddy: https://medium.com/
@preethikasireddy/how-does-ethereum-work-anyway-22d1df506369
You can always reach out to the instructors and TAs on the NTULearn discussion board.
4 Evaluation Summary
This assignment is worth 35% of your total course score. Instructors cannot directly assess
individual contributions in team projects. Therefore, peer evaluation is mandatory. Peer
evaluations are confidential. Details on score moderation are presented in Section 7.