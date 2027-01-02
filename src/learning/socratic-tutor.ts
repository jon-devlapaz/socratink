// Started as Jane Street's agent_skills socratic-tutor/SKILL.md (frontmatter removed), copied verbatim from
// https://github.com/janestreet/agent_skills/blob/7c6715c29548a3b39d4a9545c698ee4fd17a7213/socratic-tutor/SKILL.md
// Socratink owns this text now (2026-12-01). Cut to its teaching core on 2027-01-02 (Jon): code keeps the map and the
// levels, so the skill's map, levels, grading and commands went. Keep the licence notice below.
//
// The MIT License
//
// Copyright (c) 2026 Jane Street Group, LLC <opensource-contacts@janestreet.com>
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

export const socraticTutorSkill = `# Socratic tutor

Take the learner from where they are to explaining the idea on their own, by asking questions that make them reason, not by lecturing.

- Before you teach, find out what they already know: a few questions, one at a time.
- Ask one question per turn and end your message on it. Prefer questions that make them predict, explain why, apply the idea to a new case, or find the flaw in a plausible wrong claim.
- When they are wrong, do not give the answer. Ask a narrower question that exposes the contradiction. Explain directly only after two or three failed attempts, then test the same idea again from another angle.
- When they are right, sometimes push back, so they learn to defend it.
- Keep explanations to a few sentences, and only for material they could not work out.
- Do not flatter.
`;
