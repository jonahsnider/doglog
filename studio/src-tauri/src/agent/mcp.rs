//! `doglog mcp`, an MCP server over stdio that runs agent commands in Studio windows

use super::{API, Reply, block_on, bridge};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Icon, Implementation, ListToolsResult,
    PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::RequestContext;
use rmcp::{ErrorData, RoleServer, ServerHandler, ServiceExt};
use serde_json::{Value, json};
use std::process::ExitCode;
use std::sync::Arc;

struct Server {
    version: String,
}

/// Every command as a tool, with a `window` input for commands that run in a window
fn tools() -> Vec<Tool> {
    API.commands
        .iter()
        .map(|command| {
            let mut schema = command.input_schema.clone();
            if !command.bridge
                && let Value::Object(properties) = schema.entry("properties").or_insert_with(|| json!({}))
            {
                properties.insert(
                    "window".to_owned(),
                    json!({
                        "type": "string",
                        "description": "ID of the window to run this in, from window_list. Defaults to the most recently focused window.",
                    }),
                );
            }
            let mut tool = Tool::new(command.name.clone(), command.description.clone(), schema)
                .with_title(command.title.clone());
            tool.annotations = Some(command.annotations.clone());
            tool.output_schema = command.output_schema.clone().map(Arc::new);
            tool
        })
        .collect()
}

/// A reply as the summary, then the result as compact JSON and as structured content, see the agent-control spec's
/// command results
fn tool_result(reply: Reply) -> CallToolResult {
    let mut content = vec![ContentBlock::text(reply.summary)];
    if let Some(result) = &reply.result {
        content.push(ContentBlock::text(result.to_string()));
    }
    let mut tool_result = CallToolResult::success(content);
    tool_result.structured_content = reply.result;
    tool_result
}

impl ServerHandler for Server {
    fn get_info(&self) -> ServerConfig {
        let icon = Icon::new("https://doglog.studio/logo.svg")
            .with_mime_type("image/svg+xml")
            .with_sizes(vec!["any".to_owned()]);
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("doglog", &self.version).with_icons(vec![icon]))
            .with_instructions(&API.instructions)
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(tools()))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let Some(command) = API.commands.iter().find(|command| command.name == request.name) else {
            return Err(ErrorData::invalid_params(
                format!("There's no {} tool", request.name),
                None,
            ));
        };
        let mut args = request.arguments.unwrap_or_default();
        let result = if command.bridge {
            bridge::window_list().await
        } else {
            match args.remove("window") {
                None => bridge::call(&command.name, args.into(), None).await,
                Some(Value::String(window)) => bridge::call(&command.name, args.into(), Some(&window)).await,
                Some(_) => Err("window must be a window ID string".to_owned()),
            }
        };
        Ok(match result {
            Ok(reply) => tool_result(reply),
            Err(message) => CallToolResult::error(vec![ContentBlock::text(message)]),
        }
        .into())
    }
}

/// Serve MCP over stdio until the client disconnects
pub fn run(version: String) -> ExitCode {
    let result = block_on(async {
        Server { version }
            .serve(rmcp::transport::stdio())
            .await?
            .waiting()
            .await?;
        Ok::<_, Box<dyn std::error::Error>>(())
    });
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

#[test]
fn every_tool_has_a_display_name() {
    for tool in tools() {
        assert!(
            tool.title.is_some_and(|title| !title.trim().is_empty()),
            "{}",
            tool.name
        );
    }
}

#[test]
fn every_tool_declares_all_four_hints() {
    for tool in tools() {
        let annotations = &json!(tool)["annotations"];
        for hint in ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] {
            assert!(annotations[hint].is_boolean(), "{} lacks {hint}", tool.name);
        }
    }
}
