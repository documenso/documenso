variable "project" {
  description = "Project identifier used in naming."
  type        = string
}

variable "environment" {
  description = "Environment identifier used in naming."
  type        = string
}

variable "secrets" {
  description = "Secrets Manager secrets to create, keyed by path under /<project>-<environment>/."
  type = map(object({
    description = string
  }))
  default = {}
}

variable "secret_values" {
  description = "JSON key/value pairs stored in each secret, keyed like var.secrets. Kept separate because for_each cannot iterate a sensitive map."
  type        = map(map(string))
  sensitive   = true
  default     = {}
}

variable "recovery_window_in_days" {
  description = "Days a deleted secret can be restored before Secrets Manager removes it."
  type        = number
  default     = 7
}

variable "tags" {
  description = "Tags to apply to resources."
  type        = map(string)
  default     = {}
}
