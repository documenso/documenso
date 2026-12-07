{{- define "postgresBackup.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "postgresBackup.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "postgresBackup.labels" -}}
app.kubernetes.io/name: {{ include "postgresBackup.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version | replace "+" "_" }}
augend.io/bank: {{ .Values.bank | quote }}
augend.io/env: {{ .Values.env | quote }}
{{- end -}}

{{- define "postgresBackup.selectorLabels" -}}
app.kubernetes.io/name: {{ include "postgresBackup.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "postgresBackup.workerGroup" -}}
{{- .Values.placement.workerGroup | default (printf "%s-%s" .Values.bank .Values.env) -}}
{{- end -}}

{{- define "postgresBackup.nodeSelector" -}}
{{- $wg := include "postgresBackup.workerGroup" . -}}
{{- $selector := dict "worker-group" $wg -}}
{{- range $k, $v := .Values.placement.nodeSelector }}
{{- $_ := set $selector $k $v -}}
{{- end -}}
{{- range $k, $v := .Values.placement.extraNodeSelector }}
{{- $_ := set $selector $k $v -}}
{{- end -}}
{{ toYaml $selector }}
{{- end -}}
