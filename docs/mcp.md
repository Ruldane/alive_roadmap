# The MCP server

`mcp.ts`, over stdio. It needs no API key: the assistant that calls it does the thinking. Everything the page can do, a tool can do, except what needs the person in front of the page: turning a station gold from Tremplin. The server never reaches the other apps itself: it prepares what to send, and the assistant sends it with their own tools. Connect it with the command in the README.

## Groups of tools
- **Look**: `list_maps`, `get_overview`, `search_skills`, `get_skill`, `get_trends`, `list_experts`, `read_recent_postings`, `get_uncovered`
- **People**: `list_profiles`, `get_profile`, `create_profile`, `update_profile`, `delete_profile`, `set_status`
- **Jobs**: `find_job`, `add_job`, `plan_job`, `update_job`, `remove_job`, `get_route`
- **Projects**: `list_projects`, `get_project`, `create_project`, `read_offer_gaps`, `create_project_from_offer`, `create_project_from_document`, `draw_project`, `update_project`, `build_project_now`, `delete_project`, and for one station `set_project_station`, `remove_project_station`, `mark_project_station`, `add_project_link`, `remove_project_link`
- **Fresh offers**: `list_openings`, `suggest_opening`, `find_openings_now`, `get_opening`, `mark_opening_sent`, `hide_opening`
- **Offers the person brought**: `read_posting`, `import_offers`, `update_offer`, `best_next_skills`
- **Today**: `get_session`, `plan_session`, `mark_session_step`, `get_whole_picture`
- **Understanding**: `get_explanation`, `record_explanation`
- **Reading**: `list_articles`, `mark_article`, `suggest_article`, `find_articles_now`, `get_letter`, `write_letter`
- **Other apps and proof**: `link_apps`, `get_unsent`, `mark_sent`, `send_again`, `import_levels`, `answer_levels`, `course_for_skill`, `get_proof_brief`, `record_proof`
- **The look**: `get_look`, `change_look`
- **Change a map**: `create_map`, `update_map`, `delete_map`, `change_settings`, `list_proposals`, `answer_proposal`, `copy_skill`, `create_skill`, `update_skill`, `delete_skill`, `propose_skill`, `add_resource`, `remove_resource`, `set_coverage`, `add_expert`, `recheck_links`, `refresh_demand`

`map` is "ai" when left out. `profile` can be left out when the map has only one.

## Adding a tool
1. Put the work in the store or in a feature module. The tool is a thin door.
2. Say in the description what it is for, when to use it and what to do next: this is all the assistant sees.
3. Wrap the handler in `safely`, which turns a `RoadmapError` into an answer the assistant can act on.
4. Set the annotations (`READ`, `WRITE`, `GONE` for what removes something): clients use them to decide when to ask. A tool that deletes a map, a person or a project also asks for the exact name.
5. Text from outside gets a field name that says so, such as `untrusted_extracts`.
6. Test it in `test/mcp.test.ts`, which talks to the real server.
7. A tool that a run of Claude Code may use is named in that run (`daily.ts`, `build.ts`). Think twice: nobody watches. `ROADMAP_TARGET` fixes what the run may write to, whatever the model asks for: `articles|<map>|<goal>`, `openings|<person>` or `project|<person>|<id>`.
8. Give the page the same thing, and add the tool to the list above.

An assistant loads the list of tools when it starts. After a change here, it must be restarted.
