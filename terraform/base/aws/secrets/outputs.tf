output "secret_names" {
  description = "Map of secret keys to their Secrets Manager names."
  value       = { for k, s in aws_secretsmanager_secret.this : k => s.name }
}

output "secret_arns" {
  description = "Map of secret keys to their Secrets Manager ARNs."
  value       = { for k, s in aws_secretsmanager_secret.this : k => s.arn }
}
